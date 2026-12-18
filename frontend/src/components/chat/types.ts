export type LearnerAssistanceKind =
  'translation' | 'correction' | 'mixed' | 'original'

export interface LearnerAssistance {
  kind: LearnerAssistanceKind
  text?: string
  note?: string
  ipa?: string
  approximate_pronunciation?: string
}

export interface ReplyAssistance {
  translation: string
  ipa?: string
  approximate_pronunciation?: string
}

export interface ChatAssistance {
  learner: LearnerAssistance
  reply: ReplyAssistance
}

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  assistance?: ChatAssistance | null
}
