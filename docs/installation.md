# Installation

## Docker Compose

```bash
git clone https://github.com/YOUR-ORG/lore-archive.git
cd lore-archive
docker compose up -d --build
```

Open port 3000. Persistent data is stored in the `lore_archive_data` Docker volume.

## Reverse proxy

For remote access, use HTTPS and authentication at a reverse proxy. V0.1 has no built-in user authentication. Keep the MCP endpoint private unless protected by the same access controls.

## Upgrade

Pull the new source or image, then recreate the container:

```bash
docker compose pull
docker compose up -d
```

Back up the data volume before upgrading between versions that may change the schema.
