# Local backup and isolated restore

Back up only the intended ComplyOS PostgreSQL database and configured private file directory. Resolve both explicit targets before running commands; never point a recursive operation at a home directory or workspace root.

```powershell
pg_dump --format=custom --file C:\Backups\complyos-db.dump "postgresql://USER:PASSWORD@HOST/complyos"
Copy-Item -LiteralPath C:\ComplyOS\private-files -Destination C:\Backups\complyos-private-files -Recurse
```

Restore into a separately named test database and directory, never over the source:

```powershell
createdb "postgresql://USER:PASSWORD@HOST/complyos_restore_test"
pg_restore --exit-on-error --no-owner --dbname "postgresql://USER:PASSWORD@HOST/complyos_restore_test" C:\Backups\complyos-db.dump
Copy-Item -LiteralPath C:\Backups\complyos-private-files -Destination C:\ComplyOS\restore-test-files -Recurse
```

Point a temporary API process at the restored database/directory. Query an evidence record and download its current version; verify the returned bytes hash to `EvidenceVersion.sha256`. Delete only the explicitly named restore-test database and directory after validation. A live restore was not run unless `docs/VALIDATION_HANDOVER.md` records the disposable targets and success.
