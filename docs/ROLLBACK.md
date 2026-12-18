# Rollback

Rehearse rollback with a restored backup and a write performed after candidate deployment. Record previous registry digests, exact running image IDs, Compose configuration and service presence. Promotion adds local rollback tags and a receipt under the protected runtime configuration directory. Keep a copy of the prior configuration and independent image references before release.

If candidate images fail, use the recorded project, env file, and prior release configuration. Recreate only the affected application services from the previous image digests or verified local rollback tags, using `--no-deps --no-build`. If MCP was absent previously, stop only the introduced MCP service. Keep the live database and volumes attached. Recheck authentication, existing and newly saved diagrams, collaboration and the edge routes.

Use image-only rollback only after proving the previous application versions can read and write the current schema. An incompatible migration requires a separately rehearsed recovery and reconciliation procedure before approval. Restoring an older backup alone would omit writes made after the backup. Retain all volumes and rollback images.
