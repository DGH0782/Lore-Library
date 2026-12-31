# Contributing

1. Open an issue describing the problem or proposed change.
2. Keep features isolated in their owning module whenever possible.
3. Do not put module-specific business logic in `core` or shared infrastructure.
4. Include database migrations and tests when changing persisted data.
5. Preserve data when a module is disabled; disabling must not delete records.
6. Keep AI-facing content human-readable and provide stable IDs for references.
7. Submit changes through a pull request with a concise description and test notes.

Third-party modules must declare their ID, version, dependencies and permissions. Arbitrary code execution by third-party modules is not supported in V0.1.
