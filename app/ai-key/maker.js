'use client'
import { useState } from 'react'

export default function KeyMaker() {
  const [note, setNote] = useState('')
  const [msg, setMsg] = useState('')

  async function make() {
    setMsg('Making it...')
    const res = await fetch('/api/updates/key', { method: 'POST' })
    if (!res.ok) return setMsg('That did not work. Try again.')
    const { key } = await res.json()
    setNote(
      `To post an update to my Homegirl, send a POST to ${location.origin}/api/updates with the header "Authorization: Bearer ${key}" and a JSON body {"from":"your name","text":"one or two sentences","link":"https://optional"}. Keep this key private.`,
    )
    setMsg('')
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(note)
      setMsg('Copied.')
    } catch {
      setMsg('Press and hold the text to copy it.')
    }
  }

  return (
    <>
      <p>A key lets an AI add notes to your Today page. It cannot read anything. Making a new key turns the old one off.</p>
      <p style={{ marginTop: 10 }}>
        <button type="button" onClick={make}>Make a new key</button>
      </p>
      {note && (
        <>
          <p style={{ marginTop: 10, wordBreak: 'break-all', userSelect: 'all' }}>{note}</p>
          <p style={{ marginTop: 10 }}>
            <button type="button" onClick={copy}>Copy instructions</button> Shown only this once.
          </p>
        </>
      )}
      {msg && <p style={{ marginTop: 10 }}>{msg}</p>}
    </>
  )
}
