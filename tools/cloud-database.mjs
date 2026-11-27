#!/usr/bin/env node
import { runDatabaseCli } from '../source/webos/ddli-lite/src/cloud-database.mjs'
process.exitCode = await runDatabaseCli()
