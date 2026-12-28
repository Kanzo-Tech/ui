---
"@kanzo-tech/ai": patch
---

When Ask's second reading of a question (its SQL check) cannot run, Ask now answers with its first reading and says it is not checked, with the engine's reason in the steps, instead of asking the person to confirm a single option. The steps now say what the question was read as. When a type is reached two ways, each option names the types it goes through, so the two no longer read the same.
