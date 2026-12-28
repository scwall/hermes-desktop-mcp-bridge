// Only the disposable Electron profile opts in; the shipped plugin defaults to off.
import { host } from '@hermes/plugin-sdk';
import plugin from '../desktop-mcp-bridge/desktop/plugin.js';
window.__mcpLocalLab = host;  // lets the driver call the laboratory RPC as the window would
export default { ...plugin, defaultEnabled: true };
