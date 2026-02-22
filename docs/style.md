# Code style guide

## Tooling

The project uses a strict TypeScript config and Biome for linting. Both type-checking and linting must pass without any warnings in each new commit.

## Testing

Tests are run with vitest. Any feature that does not require a LLM API call should be tested (unit or integration tests) WITHOUT MOCKS. Mocks should only be used for paid external APIs (i.e. LLM providers).

## Naming

All variables should be named with explicit, semantic names. All names should be full nouns: single letter variables are not allowed, even inside loops or for indices.

## Functions

Functions should never have more than two parameters: use objects with named properties instead. Whenever possible, use pure functions and unit tests them.
Return types should be explicit for every function, do not rely on TS inferrence.

## Comments

Comments should be exceptional. Well-written code should be self-explanatory for the most part, and overall functionality explanation should be documented in `docs/`. Comments should only be used to explain WHY code was written when the reason is not trivial, never to explain what the code does.

## Type casting

Type casting is strictly forbidden in this app. Use Zod to validate and type external or user data, use type guards elsewehere.
