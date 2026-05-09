import { NextRequest, NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { Redis } from '@upstash/redis'
import crypto from 'crypto'

const anthropic = new Anthropic()
const redis = new Redis({
  url: process.env.KV_REST_API_URL!,
  token: process.env.KV_REST_API_TOKEN!,
})

export async function POST(req: NextRequest) {
  const body = await req.text()
  const signature = req.headers.get('x-line-signature') ?? ''

// 署名検証
  const parsedBody = JSON.parse(body)

  if (parsedBody.events && parsedBody.events.length > 0) {
    const hash = crypto
      .createHmac('SHA256', process.env.LINE_CHANNEL_SECRET!)
      .update(body)
      .digest('base64')
    if (hash !== signature) {
      return NextResponse.json({ error: 'Invalid signature' }, { status: 403 })
    }
  }

  await Promise.all((parsedBody.events ?? []).map(handleEvent))

  return NextResponse.json({ status: 'ok' })
}

async function handleEvent(event: any) {
  if (event.type !== 'message' || event.message.type !== 'text') return

  const userId = event.source?.userId ?? 'unknown'
  const userText = event.message.text
  const replyToken = event.replyToken

  // Claude APIで返答生成
  const response = await anthropic.messages.create({
    model: 'claude-sonnet-4-20250514',
    max_tokens: 1024,
    messages: [{ role: 'user', content: userText }],
  })
  const replyText = (response.content[0] as { type: 'text'; text: string }).text

  // LINEに返信
  await fetch('https://api.line.me/v2/bot/message/reply', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${process.env.LINE_CHANNEL_ACCESS_TOKEN}`,
    },
    body: JSON.stringify({
      replyToken,
      messages: [{ type: 'text', text: replyText }],
    }),
  })

  // Redisに保存
  //const key = `chat:${userId}:${Date.now()}`
  //await redis.set(key, {
  //timestamp: new Date().toISOString(),
  //userId,
  //input: userText,
  //output: replyText,
  //})
}