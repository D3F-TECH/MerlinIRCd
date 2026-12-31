#!/usr/bin/env node

'use strict';

const path = require('node:path');

const daemonPath = path.resolve(__dirname, '..', 'server.js');

require(daemonPath);

