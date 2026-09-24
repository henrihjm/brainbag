const raycast = require("@raycast/eslint-config");

module.exports = [
  ...raycast,
  {
    ignores: ["node_modules/**", "dist/**"],
  },
];
