import { join } from 'node:path'

export interface DataPaths {
  root: string
  workflows: string
  runs: string
  artifacts: string
  versions: string
  triggers: string
  work: string
  skills: string
  settings: string
}

export function dataPaths(root: string): DataPaths {
  return {
    root,
    workflows: join(root, 'workflows'),
    runs: join(root, 'runs'),
    artifacts: join(root, 'artifacts'),
    versions: join(root, 'versions'),
    triggers: join(root, 'triggers'),
    work: join(root, 'work'),
    skills: join(root, 'skills'),
    settings: join(root, 'settings')
  }
}
