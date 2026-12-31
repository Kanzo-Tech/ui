package tech.kanzo.keycloak;

import org.jboss.logging.Logger;
import org.keycloak.Config;
import org.keycloak.common.Profile;
import org.keycloak.events.Event;
import org.keycloak.events.EventListenerProvider;
import org.keycloak.events.EventListenerProviderFactory;
import org.keycloak.events.admin.AdminEvent;
import org.keycloak.models.GroupModel;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;
import org.keycloak.models.OrganizationModel;
import org.keycloak.models.OrganizationModel.OrganizationMemberJoinEvent;
import org.keycloak.models.UserModel;
import org.keycloak.provider.EnvironmentDependentProviderFactory;

/**
 * Puts a person who accepts an invitation into the group they were invited into
 * ({@link InvitedRole}), in the same transaction that makes them a member — so the first token they
 * get carries the role.
 *
 * <p>It listens to Keycloak's provider events ({@link OrganizationMemberJoinEvent}), which every
 * registered factory receives whatever a realm's event listeners are: nothing to enable per realm.
 * The {@link EventListenerProvider} it must also return does nothing. A join with no pending role —
 * a member added by an administrator, or brokered in by the organization's identity provider — is
 * left as it is.
 */
public class InvitedRoleListener implements EventListenerProviderFactory, EnvironmentDependentProviderFactory {

    public static final String PROVIDER_ID = "kanzo-invited-role";

    private static final Logger LOG = Logger.getLogger(InvitedRoleListener.class);

    private static final EventListenerProvider NOTHING = new EventListenerProvider() {
        @Override
        public void onEvent(Event event) {
        }

        @Override
        public void onEvent(AdminEvent event, boolean includeRepresentation) {
        }

        @Override
        public void close() {
        }
    };

    @Override
    public void postInit(KeycloakSessionFactory factory) {
        factory.register(event -> {
            if (event instanceof OrganizationMemberJoinEvent join) joined(join.getSession(), join.getOrganization(), join.getUser());
        });
    }

    static void joined(KeycloakSession session, OrganizationModel organization, UserModel user) {
        InvitedRole.group(organization.getAttributes(), user.getEmail()).ifPresent(id -> {
            GroupModel group = session.groups().getGroupById(session.getContext().getRealm(), id);
            if (group != null && group.getOrganization() != null && organization.getId().equals(group.getOrganization().getId())) {
                user.joinGroup(group);
            } else {
                // The group was deleted, or moved, after the invitation was sent: the person joins with
                // no role, which is what an administrator sees and fixes, rather than a failed accept.
                LOG.warnf("invitation of %s to %s named group %s, which is not the organization's", user.getId(), organization.getAlias(), id);
            }
            organization.setAttributes(InvitedRole.spent(organization.getAttributes(), user.getEmail()));
        });
    }

    @Override
    public EventListenerProvider create(KeycloakSession session) {
        return NOTHING;
    }

    @Override
    public void init(Config.Scope config) {
    }

    @Override
    public void close() {
    }

    @Override
    public String getId() {
        return PROVIDER_ID;
    }

    @Override
    public boolean isSupported(Config.Scope config) {
        return Profile.isFeatureEnabled(Profile.Feature.ORGANIZATION);
    }
}
