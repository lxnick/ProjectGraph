#!/usr/bin/env node
'use strict';

const { main } = require('../src/cli');

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code || 0;
  },
  (err) => {
    if (err && err.pgError) {
      console.error(`\n✖ ${err.message}`);
    } else {
      console.error(err && err.stack ? err.stack : err);
    }
    process.exitCode = 1;
  }
);
