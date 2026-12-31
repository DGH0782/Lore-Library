import type { ComponentType } from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ProjectApi } from '../api';

/**
 * Props handed to a bundled frontend module page. `api` is already rooted at
 * the active project, so contributions never build project paths themselves.
 */
export type ContributionPageProps = {
  projectId: string;
  api: ReturnType<ProjectApi['forModule']>;
};

/** Manifest-like definition of a bundled frontend module contribution. */
export type FrontendContribution = {
  id: string;
  name: string;
  description: string;
  nav: {
    label: string;
    icon: LucideIcon;
  };
  Page: ComponentType<ContributionPageProps>;
};
