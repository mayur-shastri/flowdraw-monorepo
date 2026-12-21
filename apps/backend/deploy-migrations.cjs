// Run only as a one-off job using the API's existing Compose configuration.
const { spawn, spawnSync } = require("node:child_process");
const { createHash, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const readline = require("node:readline");

const root = path.join(__dirname, "prisma");
const backups = "/migration-backups";
const policy = require("./prisma/migration-policy.json");
const deadline = 10 * 60 * 1000;
const sha = data => createHash("sha256").update(data).digest("hex");
const lf = sql => sql.replace(/\r\n/g, "\n");

class Blocked extends Error {}

function requireState(condition, code) {
    if (!condition) throw new Blocked(code);
}

function run(command, args, env, code, options = {}) {
    const result = spawnSync(command, args, {
        env, stdio: ["ignore", options.capture ? "pipe" : "ignore", "ignore"],
        encoding: "utf8", timeout: options.timeout ?? deadline, maxBuffer: 1024 * 1024,
    });
    requireState(result.status === 0, code);
    return result.stdout?.trim();
}

function knownMigrations() {
    return fs.readdirSync(path.join(root, "migrations"), { withFileTypes: true })
        .filter(entry => entry.isDirectory()).map(entry => entry.name).sort().map(name => {
            requireState(/^\d{14}_[a-zA-Z0-9_]*$/.test(name), "invalid_migration_name");
            const sql = fs.readFileSync(path.join(root, "migrations", name, "migration.sql"), "utf8");
            const canonical = lf(sql);
            return { name, sql: canonical, hashes: new Set([sha(sql), sha(canonical), sha(canonical.replace(/\n/g, "\r\n"))]) };
        });
}

// Deliberately narrow. Only reviewed regular transactions with short lock and
// statement timeouts and additive DDL qualify. High-risk SQL needs an operator.
function additive(sql) {
    const statements = sql.split(";").map(statement => statement.trim()).filter(Boolean);
    if (statements.shift() !== "BEGIN" || statements.pop() !== "COMMIT" ||
        statements.shift() !== "SET LOCAL lock_timeout = '5s'" ||
        statements.shift() !== "SET LOCAL statement_timeout = '120s'") return false;
    const identifier = '"[A-Za-z_][A-Za-z_0-9]*"';
    const columns = `\\(${identifier}(?:,\\s*${identifier})*\\)`;
    const type = "(?:TEXT|BOOLEAN|INTEGER|BIGINT|JSONB|TIMESTAMP\\(3\\))";
    const createColumn = `${identifier} ${type}(?: NOT NULL)?`;
    const createKey = `CONSTRAINT ${identifier} (?:PRIMARY KEY ${columns}|FOREIGN KEY ${columns} REFERENCES ${identifier}${columns} ON DELETE CASCADE ON UPDATE CASCADE)`;
    const member = `(?:${createColumn}|${createKey})`;
    const createTable = new RegExp(`^CREATE TABLE ${identifier} \\(\\s*${member}(?:,\\s*${member})*\\s*\\)$`, "i");
    const addColumn = new RegExp(`^ALTER TABLE ${identifier} ADD COLUMN ${identifier} ${type}$`, "i");
    const createIndex = new RegExp(`^CREATE INDEX ${identifier} ON ${identifier}${columns}$`, "i");
    return statements.length > 0 && statements.every(statement =>
        createTable.test(statement) || addColumn.test(statement) || createIndex.test(statement));
}

function pgEnvironment() {
    let url;
    try { url = new URL(process.env.DATABASE_URL); } catch { throw new Blocked("invalid_database_configuration"); }
    requireState(["postgresql:", "postgres:"].includes(url.protocol) && url.hostname &&
        url.username && url.pathname.length > 1 && !url.hash &&
        [...url.searchParams.keys()].every(key => ["schema", "sslmode"].includes(key)) &&
        (url.searchParams.get("schema") ?? "public") === "public", "unsupported_database_configuration");
    const sslmode = url.searchParams.get("sslmode") ?? "prefer";
    requireState(["disable", "prefer", "require"].includes(sslmode), "unsupported_database_configuration");
    // Supply only the expected PostgreSQL variables. The URL never enters argv.
    return {
        PATH: process.env.PATH, PGHOST: url.hostname, PGPORT: url.port || "5432",
        PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password),
        PGDATABASE: decodeURIComponent(url.pathname.slice(1)), PGSSLMODE: sslmode,
        PGCONNECT_TIMEOUT: "8", PGAPPNAME: "flowdraw-schema-release",
        PGOPTIONS: "-c statement_timeout=10000 -c lock_timeout=5000",
    };
}

async function takeDatabaseLock(env) {
    // The VPS flock also covers image replacement. This independent session
    // covers the plan/backup/apply interval if two one-off jobs are started.
    const child = spawn("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1"], { env, stdio: ["pipe", "pipe", "ignore"] });
    const reader = readline.createInterface({ input: child.stdout });
    child.stdin.on("error", () => {});
    try {
        const flag = await new Promise((resolve, reject) => {
            const timer = setTimeout(() => reject(new Blocked("database_lock_unavailable")), 12000);
            child.once("error", reject);
            child.once("exit", () => reject(new Blocked("database_lock_unavailable")));
            reader.once("line", value => { clearTimeout(timer); resolve(value); });
            child.stdin.write("SET idle_session_timeout=0; SELECT pg_try_advisory_lock(790214, 10822);\n");
            child.once("close", () => clearTimeout(timer));
        });
        requireState(flag === "t", "database_lock_busy");
        return {
            assertHeld: () => requireState(child.exitCode === null && !child.killed, "database_lock_lost"),
            close: () => { reader.close(); child.stdin.end(); },
        };
    } catch (error) {
        reader.close();
        child.kill();
        throw error;
    }
}

function query(sql, env) {
    return run("psql", ["-XqAt", "-v", "ON_ERROR_STOP=1", "-c", sql], env, "database_query_failed", { capture: true, timeout: 20000 });
}

function checkIndexSizes(migration, env) {
    // Ordinary CREATE INDEX blocks writes to its table. Apply automatically
    // only on small existing relations, or tables created in this transaction.
    for (const match of migration.sql.matchAll(/\bCREATE INDEX "[A-Za-z_][A-Za-z_0-9]*" ON ("[A-Za-z_][A-Za-z_0-9]*")\(/gi)) {
        const bytes = query(`SELECT coalesce(pg_total_relation_size(to_regclass('public.${match[1]}')),0)`, env);
        requireState(BigInt(bytes) <= 64n * 1024n * 1024n, "manual_index_required:" + migration.name);
    }
}

function appliedCount(files, env) {
    const tracking = query("SELECT to_regclass('public._prisma_migrations') IS NOT NULL", env) === "t";
    const rows = tracking ? JSON.parse(query(`
        SELECT coalesce(json_agg(json_build_object('name',migration_name,'hash',checksum,'done',finished_at IS NOT NULL)
            ORDER BY started_at,id),'[]')
        FROM public._prisma_migrations WHERE rolled_back_at IS NULL
    `, env)) : [];
    if (!rows.length) {
        const nonempty = query(`SELECT EXISTS (
            SELECT FROM pg_namespace WHERE nspname NOT IN ('pg_catalog','information_schema','public')
                AND nspname !~ '^pg_'
            UNION ALL SELECT FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
                WHERE n.nspname='public' AND c.relname <> '_prisma_migrations'
                AND c.relkind IN ('r','p','v','m','f','S')
            UNION ALL SELECT FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace
                WHERE n.nspname='public' AND t.typtype IN ('d','e')
            UNION ALL SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public'
            UNION ALL SELECT FROM pg_extension WHERE extname <> 'plpgsql'
        )`, env);
        requireState(nonempty === "f", "baseline_required");
    }
    requireState(rows.length <= files.length && rows.every((row, index) =>
        row.done && row.name === files[index].name && files[index].hashes.has(row.hash)), "migration_history_mismatch");
    return rows.length;
}

async function backup(env) {
    const dir = fs.statSync(backups);
    requireState(dir.isDirectory() && (dir.mode & 0o077) === 0, "backup_directory_not_private");
    const databaseSize = BigInt(query("SELECT pg_database_size(current_database())", env));
    const free = fs.statfsSync(backups, { bigint: true });
    requireState(free.bsize * free.bavail >= 2n * databaseSize + 64n * 1024n * 1024n, "backup_space_insufficient");
    const filename = `flowdraw-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.dump`;
    const archive = path.join(backups, filename);
    const partial = archive + ".partial";
    const checksum = archive + ".sha256";
    const checksumPartial = checksum + ".partial";
    try {
        run("pg_dump", ["--no-password", "--format=custom", "--lock-wait-timeout=5000", "--file", partial], {
            ...env, PGOPTIONS: "-c statement_timeout=0",
        }, "backup_failed");
        requireState(fs.statSync(partial).size > 0, "backup_empty");
        run("pg_restore", ["--file=/dev/null", partial], env, "backup_validation_failed");
        const hash = createHash("sha256");
        for await (const chunk of fs.createReadStream(partial)) hash.update(chunk);
        fs.writeFileSync(checksumPartial, `${hash.digest("hex")}  ${filename}\n`, { flag: "wx", mode: 0o600 });
        for (const file of [partial, checksumPartial]) {
            const fd = fs.openSync(file, "r");
            try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        }
        fs.renameSync(partial, archive);
        fs.renameSync(checksumPartial, checksum);
        const fd = fs.openSync(backups, "r");
        try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
        console.log("Verified pre-migration backup: " + filename);
    } finally {
        fs.rmSync(partial, { force: true });
        fs.rmSync(checksumPartial, { force: true });
    }
}

async function main() {
    process.umask(0o077);
    requireState(!process.env.PRISMA_SCHEMA_DISABLE_ADVISORY_LOCK, "prisma_lock_must_be_enabled");
    const env = pgEnvironment();
    const files = knownMigrations();
    const lock = await takeDatabaseLock(env);
    try {
        const applied = appliedCount(files, env);
        const pending = files.slice(applied);
        for (const migration of pending) {
            const hash = sha(migration.sql);
            const bootstrap = applied === 0 && policy.bootstrap[migration.name] === hash;
            requireState(bootstrap || (policy.automatic[migration.name] === hash && additive(migration.sql)),
                "manual_migration_required:" + migration.name);
            if (!bootstrap) checkIndexSizes(migration, env);
        }
        if (!pending.length) {
            console.log("FLOWDRAW_MIGRATIONS=up_to_date");
            return;
        }
        await backup(env);
        lock.assertHeld();
        run(process.execPath, [path.join(__dirname, "node_modules/prisma/build/index.js"), "migrate", "deploy",
            "--schema", path.join(root, "schema.prisma")], process.env, "prisma_migrate_failed", { timeout: 6 * 60 * 1000 });
        lock.assertHeld();
        requireState(appliedCount(files, env) === files.length, "migration_verification_failed");
        console.log("FLOWDRAW_MIGRATIONS=applied");
    } finally {
        lock.close();
    }
}

main().catch(error => {
    console.log("FLOWDRAW_MIGRATIONS=failed");
    console.error("Migration blocked: " + (error instanceof Blocked ? error.message : "local_migration_tool_error"));
    process.exitCode = 1;
});
