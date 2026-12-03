import { describe, expect, test, vi } from 'vitest'

import { extractProjectImport, parseAiJson, sanitizeAiImport, sanitizeFollowUp } from '../src/worker/ai'

describe('AI document import', () => {
  test('bounds fields and removes duplicate suggestions', () => {
    const result = sanitizeAiImport({
      summary: '  A service agreement.  ',
      items: [
        {
          type: 'story',
          title: 'Build the client portal',
          description: 'Deliver the portal described in scope.',
          acceptance: 'Client accepts the portal.',
          priority: 'must',
          points: 5,
          source: 'Service Agreement p. 3',
          confidence: 'high',
        },
        {
          type: 'epic',
          title: ' build the client portal ',
          description: 'Duplicate',
          acceptance: '',
          priority: 'could',
          points: 8,
          source: 'p. 3',
          confidence: 'low',
        },
        {
          type: 'unexpected',
          title: 'Prepare handover',
          description: '',
          acceptance: '',
          priority: 'unexpected',
          points: 4,
          source: '',
          confidence: 'unexpected',
        },
      ],
      risks: [
        {
          title: 'Client data is not ready',
          kind: 'risk',
          likelihood: 9,
          impact: 0,
          mitigation: 'Confirm the export before sprint one.',
          source: 'Readiness checklist item 4',
          confidence: 'medium',
        },
        {
          title: 'client data is not ready',
          kind: 'issue',
          likelihood: 2,
          impact: 2,
          mitigation: 'Duplicate',
          source: 'p. 1',
          confidence: 'low',
        },
      ],
    })

    expect(result.summary).toBe('A service agreement.')
    expect(result.items).toHaveLength(2)
    expect(result.items[0].priority).toBe('must')
    expect(result.items[1].type).toBe('task')
    expect(result.items[1].priority).toBe('should')
    expect(result.items[1].points).toBe(0)
    expect(result.items[1].confidence).toBe('medium')
    expect(result.risks).toHaveLength(1)
    expect(result.risks[0].likelihood).toBe(5)
    expect(result.risks[0].impact).toBe(1)
  })

  test('sanitizes and deduplicates follow-up decisions', () => {
    const result = sanitizeFollowUp({
      summary: 'Status meeting.',
      items: [],
      risks: [],
      decisions: [
        { decision: 'Launch on 12 May', context: 'Agreed by the steering group.', owner: 'Ama', source: 'Item 3', confidence: 'high' },
        { decision: ' launch on 12 may ', context: 'Duplicate', owner: '', source: 'Item 3', confidence: 'low' },
        { decision: '', context: '', owner: '', source: '', confidence: 'high' },
      ],
    })

    expect(result.decisions).toHaveLength(1)
    expect(result.decisions[0]).toMatchObject({ decision: 'Launch on 12 May', owner: 'Ama', confidence: 'high' })
    expect(result.items).toHaveLength(0)
    expect(result.risks).toHaveLength(0)
  })

  test('reads JSON wrapped in a markdown fence', () => {
    expect(parseAiJson('```json\n{"summary":"ok","items":[],"risks":[]}\n```')).toEqual({
      summary: 'ok',
      items: [],
      risks: [],
    })
  })

  test('sends pasted content to OpenRouter with structured output', async () => {
    let requestBody: Record<string, unknown> | null = null
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>
        return new Response(
          JSON.stringify({ choices: [{ message: { content: '{"summary":"Notes imported","items":[],"risks":[]}' } }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      }),
    )

    try {
      const result = await extractProjectImport({
        provider: 'openrouter',
        apiKey: 'test-key',
        model: 'openai/gpt-4o-mini',
        fileName: 'Pasted notes',
        content: 'The delivery team should prepare the project kickoff materials.',
      })

      expect(result.summary).toBe('Notes imported')
      expect(requestBody).toMatchObject({
        model: 'openai/gpt-4o-mini',
        messages: [
          { role: 'system' },
          {
            role: 'user',
            content: expect.arrayContaining([expect.objectContaining({ type: 'text', text: expect.stringContaining('Pasted notes') })]),
          },
        ],
        response_format: { type: 'json_schema' },
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
