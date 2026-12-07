import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { registerRules } from './core.mjs';

export default function (pi: ExtensionAPI) {
  registerRules(pi);
}
