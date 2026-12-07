// Model.init() remembers its first result forever. One dropped connection while
// indexes are built at startup would otherwise fail every later write until the
// server restarts. Retry the index build for real when that happened.
async function ensureIndexes(Model) {
  try { await Model.init(); }
  catch { await Model.createIndexes(); }
}
module.exports = { ensureIndexes };
