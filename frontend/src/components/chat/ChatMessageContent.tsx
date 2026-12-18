'use client'

import { useTranslations } from 'next-intl'
import { TargetLanguageText } from '@/components/TargetLanguageText'
import { ChatMarkdown } from '@/components/chat/ChatMarkdown'
import type {
  ChatMessage,
  LearnerAssistanceKind,
} from '@/components/chat/types'

interface ChatMessageContentProps {
  message: ChatMessage
  targetLanguageCode: string
  streaming?: boolean
  onTextSelection?: (content: string) => void
}

function learnerHeading(
  kind: LearnerAssistanceKind,
  labels: { howToSay: string; correction: string; mixed: string }
): string | null {
  if (kind === 'translation') return labels.howToSay
  if (kind === 'correction') return labels.correction
  if (kind === 'mixed') return labels.mixed
  return null
}

export function ChatMessageContent({
  message,
  targetLanguageCode,
  streaming = false,
  onTextSelection,
}: ChatMessageContentProps) {
  const t = useTranslations('chat')
  const assistance =
    message.role === 'assistant' ? message.assistance : undefined
  const learner = assistance?.learner
  const reply = assistance?.reply
  const learnerText =
    learner && learner.kind !== 'original' ? learner.text : undefined
  const learnerNote =
    learner && learner.kind !== 'original' ? learner.note : undefined
  const learnerHasContent = Boolean(
    learnerText ||
    learnerNote ||
    learner?.ipa ||
    learner?.approximate_pronunciation
  )
  const learnerTitle = learner
    ? learnerHeading(learner.kind, {
        howToSay: t('assistanceHowToSay'),
        correction: t('assistanceCorrection'),
        mixed: t('assistanceMixed'),
      })
    : null
  const replyHasContent = Boolean(
    reply?.ipa || reply?.approximate_pronunciation || reply?.translation
  )

  const shellClass =
    message.role === 'user'
      ? 'bg-fl-accent text-fl-accent-fg border-fl-accent'
      : 'bg-fl-surface text-fl-fg-2 border-fl-border'
  const mainContent = message.content ? (
    message.role === 'assistant' ? (
      <ChatMarkdown>{message.content}</ChatMarkdown>
    ) : (
      message.content
    )
  ) : streaming ? (
    <span className="text-fl-muted-2 animate-pulse">▌</span>
  ) : null

  if (!assistance) {
    return (
      <TargetLanguageText
        as="div"
        languageCode={targetLanguageCode}
        className={`word-selectable max-w-[70ch] border px-4 py-3 text-left ${shellClass}`}
        onPointerUp={
          onTextSelection ? () => onTextSelection(message.content) : undefined
        }
      >
        {mainContent}
      </TargetLanguageText>
    )
  }

  return (
    <div className={`max-w-[70ch] border px-4 py-3 text-left ${shellClass}`}>
      {learnerHasContent && learner && (
        <div className="border-fl-border mb-3 space-y-1.5 border-b pb-3 text-sm">
          {learnerText && (
            <div>
              {learnerTitle && (
                <span className="text-fl-muted-1 mr-1.5 font-semibold">
                  {learnerTitle}
                </span>
              )}
              <TargetLanguageText
                as="span"
                languageCode={targetLanguageCode}
                className="text-fl-fg-2"
              >
                {learnerText}
              </TargetLanguageText>
            </div>
          )}
          {learnerNote && (
            <p className="text-fl-muted-0">
              <span className="text-fl-muted-1 mr-1.5 font-semibold">
                {t('assistanceWhy')}
              </span>
              <span>{learnerNote}</span>
            </p>
          )}
          {learner.ipa && (
            <p className="text-fl-muted-0">
              <span className="text-fl-muted-1 mr-1.5 font-semibold">
                {t('assistanceIpa')}
              </span>
              <span>{learner.ipa}</span>
            </p>
          )}
          {learner.approximate_pronunciation && (
            <p className="text-fl-muted-0">
              <span className="text-fl-muted-1 mr-1.5 font-semibold">
                {t('assistanceApproximate')}
              </span>
              <span>{learner.approximate_pronunciation}</span>
            </p>
          )}
        </div>
      )}

      <TargetLanguageText
        as="div"
        languageCode={targetLanguageCode}
        className="word-selectable"
        onPointerUp={
          onTextSelection ? () => onTextSelection(message.content) : undefined
        }
      >
        {mainContent}
      </TargetLanguageText>

      {reply && replyHasContent && (
        <div className="border-fl-border mt-3 space-y-1.5 border-t pt-3 text-sm">
          {reply.ipa && (
            <p className="text-fl-muted-0">
              <span className="text-fl-muted-1 mr-1.5 font-semibold">
                {t('assistanceIpa')}
              </span>
              <span>{reply.ipa}</span>
            </p>
          )}
          {reply.approximate_pronunciation && (
            <p className="text-fl-muted-0">
              <span className="text-fl-muted-1 mr-1.5 font-semibold">
                {t('assistanceApproximate')}
              </span>
              <span>{reply.approximate_pronunciation}</span>
            </p>
          )}
          {reply.translation && (
            <p className="text-fl-fg-2">
              <span className="text-fl-muted-1 mr-1.5 font-semibold">
                {t('assistanceReplyTranslation')}
              </span>
              <span>{reply.translation}</span>
            </p>
          )}
        </div>
      )}
    </div>
  )
}
