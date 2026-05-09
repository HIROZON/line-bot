import { NextRequest, NextResponse } from 'next/server'
import { Client, WebhookEvent } from '@line/bot-sdk'
import Anthropic from '@anthropic-ai/sdk'
import { kv } from '@vercel/kv'
import crypto from 'crypto'

const lineClient = new Client({
  channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN!,
})
const anthropic = new Anthropic()

export async function POST(req: NextRequest) {
  const body = await req.text()
  const signature = req.headers.get('x-line-signature') ?? ''

  // 署名検証
  const hash = crypto
    .createHmac('SHA256', process.env.LINE_CHANNEL_SECRET!)
    .update(body)
    .digest('base64')

  if (hash !== signature) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })
  }

  const events: WebhookEvent[] = JSON.parse(body).events
  await Promise.all(events.map(handleEvent))

  return NextResponse.json({ status: 'ok' })
}

async function handleEvent(event: WebhookEvent) {
  if (event.type !== 'message' || event.message.type !== 'text') return

  const userId = event.source.userId ?? 'unknown'
  const userText = event.message.text

  // Claude API で返答生成
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    messages: [{ role: 'user', content: userText }],
  })
  const replyText = (response.content[0] as { type: 'text'; text: string }).text

  // LINE に返信
  await lineClient.replyMessage(event.replyToken, {
    type: 'text',
    text: replyText,
  })

  // Vercel KV に保存
  const key = `chat:${userId}:${Date.now()}`
  await kv.set(key, {
    timestamp: new Date().toISOString(),
    userId,
    input: userText,
    output: replyText,
  })
}