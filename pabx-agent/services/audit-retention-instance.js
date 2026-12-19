module.exports = require("./audit-retention").createRetention({
  pool: require("../config/db"),
  audit: require("./admin-audit-instance"),
});
