package tech.kanzo.keycloak;

import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertEquals;

/** The pending role's bookkeeping, without a Keycloak; the join itself is proved on a live realm by the members service's tests. */
class InvitedRoleTest {

    @Test
    void findsTheGroupAnAddressWasInvitedIntoWhateverItsCase() {
        Map<String, List<String>> attributes = Map.of("kanzo.invitation.ana@acme.test", List.of("g-owners"), "brand", List.of("blue"));
        assertEquals(Optional.of("g-owners"), InvitedRole.group(attributes, "Ana@Acme.test"));
        assertEquals(Optional.empty(), InvitedRole.group(attributes, "bruno@acme.test"));
        assertEquals(Optional.empty(), InvitedRole.group(attributes, null));
    }

    @Test
    void spendsOnlyThatAddress() {
        Map<String, List<String>> attributes = Map.of("kanzo.invitation.ana@acme.test", List.of("g"), "kanzo.invitation.eva@acme.test", List.of("h"), "brand", List.of("blue"));
        assertEquals(Map.of("kanzo.invitation.eva@acme.test", List.of("h"), "brand", List.of("blue")), InvitedRole.spent(attributes, "ANA@acme.test"));
    }
}
