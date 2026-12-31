package tech.kanzo.keycloak;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;

/**
 * The role an invitation was sent with, kept until the invitation is accepted.
 *
 * <p>Keycloak's invitation carries an email and a name, nothing about what the person will hold
 * once they join ({@code POST /organizations/{id}/members/invite-user}). The members service
 * ({@code services/auth/members}) writes the organization group the invitee is to join as an
 * attribute of the organization, under {@link #attribute(String)}, and {@link InvitedRoleListener}
 * reads it back when the invitee joins. The organization's attributes stay out of every token
 * ({@code addOrganizationAttributes = false} in {@code realm/token-claims.tf}), so a pending
 * address is never shown to the organization's members.
 *
 * <p>What would reverse it: Keycloak carrying groups on an invitation, which would make this class
 * and its listener a parameter of the invite call.
 */
final class InvitedRole {

    static final String PREFIX = "kanzo.invitation.";

    private InvitedRole() {
    }

    /** The attribute that holds the group an address was invited into. Addresses compare without case. */
    static String attribute(String email) {
        return PREFIX + email.toLowerCase(Locale.ROOT);
    }

    /** The group the address was invited into, if it was invited with one. */
    static Optional<String> group(Map<String, List<String>> attributes, String email) {
        if (email == null || attributes == null) return Optional.empty();
        List<String> values = attributes.get(attribute(email));
        return values == null || values.isEmpty() ? Optional.empty() : Optional.of(values.get(0));
    }

    /** The attributes without the address's pending role: it is spent once the person joins. */
    static Map<String, List<String>> spent(Map<String, List<String>> attributes, String email) {
        Map<String, List<String>> left = new HashMap<>(attributes);
        left.remove(attribute(email));
        return left;
    }
}
