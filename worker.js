importScripts('./vendor/lamejs.iife.js')

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

self.onmessage = ({ data }) => {
  if (data.type !== 'export') return
  try {
    const result = mixAndEncode(data)
    self.postMessage({ type: 'complete', ...result }, [result.bytes])
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) })
  }
}

function mixAndEncode({ tracks, sampleRate, crossfadeSeconds, gapSeconds, format, bitrate }) {
  if (!tracks.length) throw new Error('Add at least one usable audio track.')
  const channelCount = Math.min(2, Math.max(...tracks.map((track) => track.channels.length)))
  const prepared = tracks.map((track) => ({
    channels: track.channels.map((channel) => channel instanceof Float32Array ? channel : new Float32Array(channel)),
    volume: clamp(track.volume, 0, 2),
  }))
  const crossfadeFrames = Math.round(Math.max(0, crossfadeSeconds) * sampleRate)
  const gapFrames = Math.round(Math.max(0, gapSeconds) * sampleRate)
  const fades = prepared.slice(1).map((track, index) => crossfadeFrames > 0
    ? Math.min(crossfadeFrames, prepared[index].channels[0].length, track.channels[0].length)
    : 0)
  const insertedGapCount = fades.filter((fadeFrames) => fadeFrames === 0).length
  const totalFrames = prepared.reduce((sum, track) => sum + track.channels[0].length, 0)
    - fades.reduce((sum, count) => sum + count, 0)
    + gapFrames * insertedGapCount
  if (!Number.isSafeInteger(totalFrames) || totalFrames <= 0) throw new Error('The selected ranges are empty or too large to join.')

  const mixed = Array.from({ length: channelCount }, () => new Float32Array(totalFrames))
  let cursor = 0
  let processed = 0
  let lastProgress = 0

  for (let trackIndex = 0; trackIndex < prepared.length; trackIndex += 1) {
    const track = prepared[trackIndex]
    const sourceLength = track.channels[0].length
    const fadeFrames = trackIndex === 0 ? 0 : fades[trackIndex - 1]
    if (trackIndex > 0 && fadeFrames === 0) cursor += gapFrames
    const sourceStart = Math.max(0, cursor - fadeFrames)

    for (let frame = 0; frame < sourceLength; frame += 1) {
      const outputFrame = sourceStart + frame
      const inFade = fadeFrames > 0 && frame < fadeFrames
      const blend = inFade ? (frame + 1) / (fadeFrames + 1) : 1
      for (let channel = 0; channel < channelCount; channel += 1) {
        const source = track.channels[Math.min(channel, track.channels.length - 1)]
        const incoming = source[frame] * track.volume
        mixed[channel][outputFrame] = inFade
          ? mixed[channel][outputFrame] * (1 - blend) + incoming * blend
          : incoming
      }
      processed += 1
      if ((processed & 0x3ffff) === 0) {
        const percent = Math.min(38, Math.floor(processed / totalFrames * 38))
        if (percent > lastProgress) {
          lastProgress = percent
          self.postMessage({ type: 'progress', percent, label: 'Joining tracks...' })
        }
      }
    }
    cursor = sourceStart + sourceLength
  }

  const bytes = format === 'wav'
    ? encodeWav(mixed, sampleRate)
    : encodeMp3(mixed, sampleRate, bitrate, totalFrames)
  return { bytes: bytes.buffer, mime: format === 'wav' ? 'audio/wav' : 'audio/mpeg' }
}

function encodeWav(channels, sampleRate) {
  const channelCount = channels.length
  const frameCount = channels[0].length
  const dataLength = frameCount * channelCount * 2
  const buffer = new ArrayBuffer(44 + dataLength)
  const view = new DataView(buffer)
  const writeText = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index))
  }
  writeText(0, 'RIFF')
  view.setUint32(4, 36 + dataLength, true)
  writeText(8, 'WAVE')
  writeText(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channelCount, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * channelCount * 2, true)
  view.setUint16(32, channelCount * 2, true)
  view.setUint16(34, 16, true)
  writeText(36, 'data')
  view.setUint32(40, dataLength, true)

  let offset = 44
  for (let frame = 0; frame < frameCount; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = clamp(channels[channel][frame], -1, 1)
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
    if ((frame & 0x7ffff) === 0) {
      self.postMessage({ type: 'progress', percent: 40 + Math.floor(frame / frameCount * 60), label: 'Writing WAV...' })
    }
  }
  return new Uint8Array(buffer)
}

function encodeMp3(channels, sampleRate, bitrate, frameCount) {
  if (!self.lamejs?.Mp3Encoder) throw new Error('MP3 encoder could not be loaded. Try WAV export or reload the app.')
  const encoder = new self.lamejs.Mp3Encoder(channels.length, sampleRate, Number(bitrate))
  const blockSize = 1152
  const chunks = []
  let totalBytes = 0
  for (let offset = 0; offset < frameCount; offset += blockSize) {
    const left = toInt16(channels[0], offset, blockSize)
    const encoded = channels.length === 2
      ? encoder.encodeBuffer(left, toInt16(channels[1], offset, blockSize))
      : encoder.encodeBuffer(left)
    if (encoded.length) {
      chunks.push(encoded)
      totalBytes += encoded.length
    }
    if ((offset % (blockSize * 128)) === 0) {
      self.postMessage({ type: 'progress', percent: 40 + Math.floor(offset / frameCount * 58), label: 'Encoding MP3...' })
    }
  }
  const tail = encoder.flush()
  if (tail.length) {
    chunks.push(tail)
    totalBytes += tail.length
  }
  const output = new Uint8Array(totalBytes)
  let cursor = 0
  for (const chunk of chunks) {
    output.set(chunk, cursor)
    cursor += chunk.length
  }
  return output
}

function toInt16(channel, offset, blockSize) {
  const length = Math.min(blockSize, channel.length - offset)
  const output = new Int16Array(length)
  for (let index = 0; index < length; index += 1) {
    const sample = clamp(channel[offset + index], -1, 1)
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return output
}
