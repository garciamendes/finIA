// Prints the SQL for private.role_can() to paste into a new migration.
import { capabilitiesToSql } from "../src/lib/permissions/capabilities";

console.log(capabilitiesToSql());
