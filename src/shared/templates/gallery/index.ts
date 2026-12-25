import type { WorkflowTemplate } from '../../types'
import { competitorResearchTemplate } from './competitor-research'
import { podcastClipsTemplate } from './podcast-clips'
import { websiteAuditTemplate } from './website-audit'
import { weeklyNewsletterTemplate } from './weekly-newsletter'
import { youtubeToBlogTemplate } from './youtube-to-blog'

/** Starter workflows for the gallery, besides blank and reels. */
export const GALLERY_TEMPLATES: WorkflowTemplate[] = [
  competitorResearchTemplate,
  websiteAuditTemplate,
  youtubeToBlogTemplate,
  podcastClipsTemplate,
  weeklyNewsletterTemplate
]

export {
  competitorResearchTemplate,
  podcastClipsTemplate,
  websiteAuditTemplate,
  weeklyNewsletterTemplate,
  youtubeToBlogTemplate
}
