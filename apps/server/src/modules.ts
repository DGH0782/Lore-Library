export type ModuleDefinition = { id: string; name: string; description: string; required?: boolean; dependencies?: string[]; status: 'implemented' | 'scaffold' };

// Module manifests are deliberately declarative. Feature code stays in its own module.
export const moduleDefinitions: ModuleDefinition[] = [
  { id: 'lore-archive', name: 'Lore Archive', description: 'Create, edit, organize and cross-reference lore entries.', required: true, status: 'implemented' },
  { id: 'terminology', name: 'Terminology', description: 'Maintain a searchable glossary of project-specific terms.', status: 'implemented' },
  { id: 'status-tags', name: 'Status & Tags', description: 'Track entry maturity and apply reusable tags.', dependencies: ['lore-archive'], status: 'implemented' },
  { id: 'roadmaps', name: 'Roadmaps', description: 'Plan milestones and project work.', status: 'scaffold' },
  { id: 'flowcharts', name: 'Flowcharts', description: 'Create visual event chains and decision diagrams.', status: 'scaffold' },
  { id: 'timetables', name: 'Timetables', description: 'Organize historical events and chronology.', status: 'scaffold' }
];
