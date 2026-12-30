// Text that a TV, or anything else on the network, gave about itself (its name, its model). It ends up in front of a
// coding agent, and any device can claim any name: only a short, plain label gets through, never lines, links or commands.
export const plain = (s, max = 40) => String(s ?? '').normalize('NFKC').replace(/[^\p{L}\p{M}\p{N} ._'()[\]+-]+/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max).trim();
