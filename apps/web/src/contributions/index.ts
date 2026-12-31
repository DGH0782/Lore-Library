import { terminologyContribution } from './terminology';
import type { FrontendContribution } from './types';

/**
 * Registry of bundled frontend module contributions. A contribution becomes
 * reachable only when the project's module GET reports its module as enabled.
 */
export const frontendContributions: FrontendContribution[] = [terminologyContribution];

export const contributionMap = new Map<string, FrontendContribution>(
  frontendContributions.map((contribution) => [contribution.id, contribution]),
);

export const contributionIds = new Set<string>(frontendContributions.map((c) => c.id));

export type { FrontendContribution, ContributionPageProps } from './types';
