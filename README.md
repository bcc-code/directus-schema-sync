# Schema Sync for Directus

The better way to sync your Directus schema, **configuration** and selected **data** between environments.

Splits the schema file into multiple files once per collection, for easier management in git and working with the schema files in general.

![Schema Sync](https://raw.githubusercontent.com/bcc-code/directus-schema-sync/8b44ddba3a07dc881b44c003b39b7951b80a22f3/SchemaSync.png)

Sync **chosen** data such as
 - **Permissions**
 - **Flows**
 - **Dashboards**
 - **Your own data**
 - **Test data for CI/CD flows**

**Automatically** export and import both the schema and data when you make changes via Directus or in the **json data files**


Upon installing configure what data you wish to export from the DB and be able to commit to your repository. Then on the other environments you can import the schema and data automatically.

**Auto Import** the schema and data when Directus starts up. This is useful for production environments. Using a **locking mechanism**, only one instance of Directus will import the schema and data. Use **Lazy Import** to do this in the background instead of delaying start-up.

**IMPORTANT** Always be careful with what you export and commit to your repository.

# Install

Depending on how you already are using Directus you can either install this plugin using a custom Docker image, or npm.

NOTE: Installing via marketplace is not recommended as you would still need to execute the install command as well as configure the config files.

 - ** DIRECTUS 12 ** Use version 4.*
 - ** DIRECTUS 11 ** Use version 3.*
 - ** DIRECTUS < 10 ** Use version 2.*

---

Follow the instructions below to install the extension, ensure to first install the extension on your local environment and then export the schema and data. This will create the necessary files for the extension to work. Only once you have the files can you update your .env file with the `SCHEMA_SYNC` variable.

## 1 via Docker

If you don't already have a Dockerfile, you can use the following [instructions to get started.](https://docs.directus.io/extensions/installing-extensions.html)

Create a folder called `schema-sync` on root. This will soon contain the config and data files for what you want to import and export.

Update your Dockerfile to include the following:

```dockerfile
RUN pnpm install directus-extension-schema-sync
# This is for when building for production
COPY ./schema-sync ./schema-sync
```

In your `docker-compose` file we need to add the `schema-sync` so that we can commit it to git, and so you can edit/change the config files and have it in sync with the docker container
```yaml
// docker-compose.yaml
volumes:
  - ./schema-sync:/directus/schema-sync
```

(re)Build and run your container.

Once it is running, run the following command (from host) to install the extension's columns in the database and add the config folder.
	
 	Replace the `my-directus` with the name of your service running directus if it is different

```bash
// docker exec -it <container> <command>
docker compose exec -it my-directus npx directus schema-sync install --force
```

	We are using force since we do want to replace the `schema-sync` folder already added as a volume

---

## 1 via NPM (Assuming you are running Directus via NPM)

 1. `npm install directus-extension-schema-sync`
 2. Then run `directus schema-sync install` to install the extension's columns in the database and add the config folder
 3. Edit the `config.js` in the schema directory and add your collections you want to sync
 4. Finally run `directus schema-sync export` to export the schema and data from the Directus API

## 2 Configuration

View and edit the schema-sync/*_config.js_ file to include the collections you want to sync.

To automatically import and export the schema and data, set the `SCHEMA_SYNC` environment variable to `IMPORT`, `LAZY_IMPORT`, `EXPORT`, `BOTH` or `LAZY_BOTH`.
In production it is advised to set `SCHEMA_SYNC` to `IMPORT` (or `LAZY_IMPORT`, see below) and in local development to `BOTH`.

Note: This extension will not work if there is no row in the `directus_settings` database table. To avoid this happening, make sure `PROJECT_NAME` configuration variable is set when Directus is first time installed into the database. Alternatively, if Directus is already installed, just manually create a row in `directus_settings`, if one is not already there, with whatever project name you want and keep everything else to defaults.

### Lazy import

`SCHEMA_SYNC=IMPORT` imports before Directus starts accepting requests, so start-up waits for it (longer the more there is to import, close to nothing when nothing changed). With `SCHEMA_SYNC=LAZY_IMPORT` Directus starts straight away and the import runs in the background once the server is listening, much like an admin applying the same changes through the Directus admin app.

> [!WARNING]
> With `LAZY_IMPORT` the schema and data **may be outdated when the server receives its first requests**. Until the import has finished, requests are served from the previous schema, permissions, flows and settings, and while it runs they can see it half applied (e.g. a new collection whose permissions are not imported yet). Only use it when your clients can handle that, for example when new fields are optional, or when a short window of `403`s or missing fields after a deploy is acceptable. Use `IMPORT` when the first request must see the new schema.

How it behaves with multiple instances/containers:

 - As with `IMPORT`, only the instance that acquires the lock imports, the others skip it (`Schema sync skipped: locked by another process`).
 - Once the import finishes, Directus' caches are flushed and every instance is told the schema changed and to reload its flows. Other instances only hear about this when Redis is configured (`REDIS` or `REDIS_*`, plus `CACHE_STORE=redis` when caching is enabled), which Directus already requires when running more than one instance.
 - If the import fails, the lock is released and the next start tries again.
 - Look for `Schema sync: import finished in …ms` in the logs to see when the instance is up to date.

### Exporting from a deployed environment

`SCHEMA_SYNC=LAZY_BOTH` imports like `LAZY_IMPORT`, and once the import is done it exports changes made in the admin to the files, like `BOTH`. Use it to get changes made in a deployed environment back into the repository, e.g. with another extension that commits the files (see [After an export](#after-an-export)).

Unlike `BOTH`, its exports don't mark the database as imported (`mv_hash`/`mv_ts`). So the next deployment still imports its files, also when they were exported before the change in the admin.

The files are written to the instance's own disk. With several instances, or after a restart, the files of an instance only show the changes it exported itself, until the full export described below.

### After an export

When exporting (`EXPORT`, `BOTH` or `LAZY_BOTH`), changes are exported to their files right away. Once nothing has changed for 5 seconds, everything is exported again, so all files match the database also for changes another instance made, `hash.txt` is updated, and the action `schema-sync.exported` is emitted with:

| Key | Value |
| --- | ----- |
| `hash` | The hash written to `hash.txt` |
| `ts` | The timestamp written to `hash.txt` |
| `schemaDir` | Absolute path of the `schema-sync` folder, with `hash.txt` and `data/` |

```js
export default ({ action }) => {
	action('schema-sync.exported', async ({ hash, schemaDir }) => {
		// e.g. commit the files in schemaDir and open a pull request
	});
};
```

The action is emitted on the instance where the change was made.

### Tips

**Order matters** when importing and exporting. For example if you have a collection (A) with a relation to another collection (B), then ensure in the config that collection (B) comes first. This is so when we import, we first import B, then A. Deletions happen afterward in the reverse order.

**Editing the exported files by hand**, e.g. the schema files or resolving a merge conflict in them, is fine. Run `npx directus schema-sync hash` afterwards so `hash.txt` (and the schema hash in `schema.json`) change, otherwise other environments will not import your edits.

You can create **additional config files** with the other config files, and set the name on the `SCHEMA_SYNC_CONFIG` env variable. For example to include a test data set used during testing in CI/CD. Additional config files need to export `syncCustomCollections` object like in the `config.js` file.

View the comments in the `config.js` file for more information.

Set `emitEvents: false` on a collection to skip Directus events (flows/hooks) during import mutations. Default is `true`.

### Exporting users with passwords
This does not work out of the box due to Directus masking the exported password. In order to export the hashed value you can add the following to the `schema-sync/directus_config.js` file within the `directus_users` object.

```js
onExport: async (item, itemsSrv) => {
	if (item.password && item.password === '**********') {
		const user = await itemsSrv.knex.select('password').from('directus_users').where('id', item.id).first();
		if (user) {
			item.password = user.password;
		}
	}

	return item;
},
// And then to import the password
onImport: async (item, itemsSrv) => {
	if (item.password && item.password.startsWith('$argon')) {
		await itemsSrv.knex('directus_users').update('password', item.password).where('id', item.id);
		item.password = '**********';
	}

	return item;
},
```

## Environment Variables

| Variable | Description | Default |
| -------- | ----------- | ------- |
| `SCHEMA_SYNC` | Set to automatically do **IMPORT**, **LAZY_IMPORT**, **EXPORT**, **BOTH** or **LAZY_BOTH**. `LAZY_IMPORT` imports in the background after start-up, so the schema may be outdated for the first requests, see [Lazy import](#lazy-import). `LAZY_BOTH` also exports afterwards, see [Exporting from a deployed environment](#exporting-from-a-deployed-environment) | `null` |
| `SCHEMA_SYNC_CONFIG` | (optional) An additional config file to use in addition, eg. `test_config.js` | `null` |
| `SCHEMA_SYNC_SPLIT` | (optional) Splits the schema file into multiple files once per collection | `true` |
| `SCHEMA_SYNC_SAFE` | (optional) Safe mode for schema import. Filters destructive diff operations (deletes), so project-specific collections/fields/relations are not removed. | `false` |
| `SCHEMA_SYNC_MERGE` | (optional) Only insert and update items found in the import set (including duplicates). Does not remove items in the DB that are not in the import set. | `false` |
| `SCHEMA_SYNC_DATA_ONLY` | (optional) Only sync data. Does not sync the schema (schema.json or the split schema). | `false` |


## CI Commands

Besides auto importing and exporting, you can also run the commands manually.

`npx directus schema-sync [command]`

| Command | Description |
| ------- | ----------- |
| `export` | Export the schema and data from the Directus API |
| `import` | Import the schema and data to the Directus API (options: `merge`, `data`, `-f, --force`) |
| `hash`| Recalculate the schema hash in `schema.json` and the hash for all the data files. Run it after editing the exported files by hand (already happens after export) |
| `install` | Install the extension's columns in the database and add the config folder (options: `force`) |
| `export-schema` | Export only the schema (options: --split <boolean>) |
| `import-schema` | Import only the schema (options: `-f, --force`) |

By default the schema is skipped when the schema files hash the same as the database's schema. Use `--force` (`-f`) to diff and apply it anyway. `SCHEMA_SYNC_SAFE` still applies.

## Migrating from V2 to V3

Update the `schema-sync/directus_config.js` file with the following:

Replace `directus_roles`
Add `directus_policies` 
Replace `directus_permissions`
Add `directus_access`

```
…
	directus_roles: {
		watch: ['roles'],
		linkedFields: ['parent'],
		query: {
			sort: ['name'],
		},
	},
	directus_policies: {
		watch: ['policies'],
		query: {
			sort: ['name'],
		},
	},
	directus_permissions: {
		watch: ['permissions', 'collections', 'fields'],
		excludeFields: ['id'],
		getKey: o => `${o.policy}-${o.collection}-${o.action}`,
		query: {
			sort: ['policy', 'collection', 'action'],
		},
	},
	directus_access: {
		watch: ['access'],
		excludeFields: ['id'],
		getKey: o => `${o.role ?? o.user ?? 'public'}-${o.policy}`,
		query: {
			sort: ['role', 'policy'],
			filter: {
				user: { _null: true },
			},
		},
	},
…
```

## Contributing

Contributions are welcome. Please open an issue or pull request.

View changelog for more information. [CHANGELOG.md](https://github.com/bcc-code/directus-schema-sync/blob/main/CHANGELOG.md)