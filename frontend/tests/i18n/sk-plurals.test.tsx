import { render, screen } from '@testing-library/react'
import { NextIntlClientProvider, useTranslations } from 'next-intl'
import { describe, expect, it } from 'vitest'

import sk from '../../../messages/sk.json'

function PluralExamples({ count }: { count: number }) {
  const grammar = useTranslations('grammar')
  const billing = useTranslations('billing')
  const vocabulary = useTranslations('vocabulary')
  const feedback = useTranslations('feedback')
  const common = useTranslations('common')

  return (
    <>
      <p>{grammar('topicsFound', { count })}</p>
      <p>{billing('trialDays', { days: count })}</p>
      <p>{vocabulary('sets', { count })}</p>
      <p>{feedback('comments', { count })}</p>
      <p>{common('errorMessage')}</p>
    </>
  )
}

describe('Slovak plural messages', () => {
  it.each([
    [1, 'Nájdená 1 téma', '1 deň skúšobnej doby', '1 sada', '1 komentár'],
    [2, 'Nájdené 2 témy', '2 dni skúšobnej doby', '2 sady', '2 komentáre'],
    [4, 'Nájdené 4 témy', '4 dni skúšobnej doby', '4 sady', '4 komentáre'],
    [5, 'Nájdených 5 tém', '5 dní skúšobnej doby', '5 sád', '5 komentárov'],
    [11, 'Nájdených 11 tém', '11 dní skúšobnej doby', '11 sád', '11 komentárov'],
    [21, 'Nájdených 21 tém', '21 dní skúšobnej doby', '21 sád', '21 komentárov'],
    [22, 'Nájdených 22 tém', '22 dní skúšobnej doby', '22 sád', '22 komentárov'],
    [25, 'Nájdených 25 tém', '25 dní skúšobnej doby', '25 sád', '25 komentárov'],
  ])('formats %i with the correct Slovak forms', (count, topics, days, sets, comments) => {
    render(
      <NextIntlClientProvider locale="sk" messages={sk} timeZone="UTC">
        <PluralExamples count={count} />
      </NextIntlClientProvider>
    )

    expect(screen.getByText(topics)).toBeInTheDocument()
    expect(screen.getByText(days)).toBeInTheDocument()
    expect(screen.getByText(sets)).toBeInTheDocument()
    expect(screen.getByText(comments)).toBeInTheDocument()
    expect(screen.getByText(sk.common.errorMessage)).toBeInTheDocument()
  })
})
