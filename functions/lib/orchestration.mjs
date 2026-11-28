import { specialists } from './specialist-catalog.mjs';

export const dependencies = Object.freeze({
  business_discovery: [],

  lead_verification: [
    'business_discovery'
  ],

  opportunity_scoring: [
    'lead_verification'
  ],

  website_diagnostics: [
    'opportunity_scoring'
  ],

  competitor_research: [
    'opportunity_scoring'
  ],

  website_architecture: [
    'competitor_research'
  ],

  brand_development: [
    'competitor_research'
  ],

  ui_ux_design: [
    'website_architecture',
    'brand_development'
  ],

  copywriting: [
    'brand_development',
    'website_architecture'
  ],

  frontend_engineering: [
    'ui_ux_design',
    'copywriting'
  ],

  backend_engineering: [
    'website_architecture'
  ],

  seo_optimization: [
    'copywriting',
    'website_diagnostics'
  ],

  accessibility: [
    'frontend_engineering'
  ],

  performance_optimization: [
    'frontend_engineering'
  ],

  security_review: [
    'backend_engineering'
  ],

  quality_assurance: [
    'accessibility',
    'performance_optimization',
    'security_review',
    'seo_optimization'
  ],

  marketing_content: [
    'brand_development',
    'copywriting'
  ],

  growth_strategy: [
    'marketing_content',
    'competitor_research'
  ],

  sales_proposals: [
    'quality_assurance',
    'growth_strategy'
  ],

  project_management: [
    'sales_proposals'
  ],

  customer_support: [
    'project_management'
  ]
});

export function validateGraph(graph = dependencies) {
  const names = Object.keys(specialists);
  const visiting = new Set();
  const visited = new Set();

  if (Object.keys(graph).length !== names.length) {
    throw new Error('Specialist count mismatch');
  }

  function visit(name) {
    if (!Object.hasOwn(specialists,name) ||
        !Array.isArray(graph[name])) {
      throw new Error('Unknown specialist: ' + name);
    }

    if (visiting.has(name)) {
      throw new Error('Circular dependency: ' + name);
    }

    if (visited.has(name)) return;

    visiting.add(name);

    for (const parent of graph[name]) {
      visit(parent);
    }

    visiting.delete(name);
    visited.add(name);
  }

  for (const name of names) visit(name);

  return [...visited];
}

export function createPlan() {
  return validateGraph().map(name => ({
    specialist:name,
    module:specialists[name][0],
    mode:specialists[name][1],
    dependencies:[...dependencies[name]],
    state:'pending',
    attempts:0,
    maxAttempts:3,
    requiresReview:true,
    outboundEnabled:false
  }));
}

export function readyTasks(tasks, limit = 3) {
  if (!Number.isInteger(limit) ||
      limit < 1 || limit > 12) {
    throw new Error('Invalid execution limit');
  }

  const states = new Map(
    tasks.map(t => [t.specialist,t.state])
  );

  return tasks.filter(task =>
    task.state === 'pending' &&
    task.attempts < task.maxAttempts &&
    Object.hasOwn(dependencies,task.specialist) &&
    dependencies[task.specialist].every(
      name => states.get(name) === 'accepted'
    )
  ).slice(0,limit);
}

export function summarizePlan(tasks) {
  const counts = {};

  for (const task of tasks) {
    counts[task.state] =
      (counts[task.state] || 0) + 1;
  }

  const complete = Object.keys(specialists).every(
    name => tasks.some(t =>
      t.specialist === name &&
      t.state === 'accepted'
    )
  );

  return {
    total:tasks.length,
    counts,
    ready:readyTasks(tasks).length,
    complete,
    outboundEnabled:false,
    financialTransactions:false,
    automaticPublication:false
  };
}
