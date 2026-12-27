/** Opening the agent drawer (SES-4) from a node or a button. */

/** The DOM id of what stands for an agent in the picture of the view on screen. */
export function agentNodeId(agentId: string): string {
  return `agent-node-${agentId}`;
}

/**
 * Follows `hash`, with the focus on `opener` first: the drawer gives the focus
 * back to whatever had it, and a click does not focus an SVG node, nor a button
 * in every browser.
 */
export function openAgent(opener: HTMLOrSVGElement, hash: string): void {
  opener.focus({ preventScroll: true });
  window.location.hash = hash;
}
