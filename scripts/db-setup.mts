// Create the local SQLite database, or bring its schema up to date.
import { databasePath, openDb } from "../src/db/client";
import { listCvVersions } from "../src/cv/versions";

const file = databasePath();
const db = openDb(file);
console.log(`Database ready at ${file} (${listCvVersions(db).length} CV version(s)).`);
