const { resolveDefaultWorkspace } = require("../services/eventWorkspaces");
// Opt-in for future scoped handlers. Not mounted on legacy application routes.
async function resolveWorkspace(req, res, next) {
  try {
    req.workspaceContext = await resolveDefaultWorkspace({ accountId: req.user?.id, workspaceId: req.params?.workspaceId });
    next();
  } catch (error) {
    if (error.status) return res.status(error.status).json({ message: error.message, code: error.code });
    return res.status(500).json({ message: "Could not resolve wedding workspace." });
  }
}
module.exports = { resolveWorkspace };
