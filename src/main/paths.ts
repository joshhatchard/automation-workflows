import { join } from 'node:path'

export interface DataPaths {
  root: string
  workflows: string
  runs: string
  artifacts: string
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
    work: join(root, 'work'),
    skills: join(root, 'skills'),
    settings: join(root, 'settings')
  }
}
