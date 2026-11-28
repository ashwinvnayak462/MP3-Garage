import { useEffect, useRef, useState } from 'react'
import {
  Download,
  FolderOpen,
  ListPlus,
  Merge,
  Pause,
  Play,
  RotateCcw,
  Scissors,
  SkipBack,
  Trash2,
  ArrowUp,
  ArrowDown,
  Volume2,
  WandSparkles,
  Waves,
  X,
} from 'lucide-react'
import './App.css'

const formatTime = (seconds) => {
  if (!Number.isFinite(seconds)) return '0:00.000'
  const minutes = Math.floor(seconds / 60)
  const remainder = seconds - minutes * 60
  return `${minutes}:${remainder.toFixed(3).padStart(6, '0')}`
}

function audioBufferToWav(buffer) {
  const channels = buffer.numberOfChannels
  const sampleRate = buffer.sampleRate
  const bytesPerSample = 2
  const blockAlign = channels * bytesPerSample
  const dataLength = buffer.length * blockAlign
  const wav = new ArrayBuffer(44 + dataLength)
  const view = new DataView(wav)

  const write = (offset, text) => {
    for (let index = 0; index < text.length; index += 1) {
      view.setUint8(offset + index, text.charCodeAt(index))
    }
  }

  write(0, 'RIFF')
  view.setUint32(4, 36 + dataLength, true)
  write(8, 'WAVE')
  write(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * blockAlign, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  write(36, 'data')
  view.setUint32(40, dataLength, true)

  const channelData = Array.from({ length: channels }, (_, channel) =>
    buffer.getChannelData(channel),
  )
  let offset = 44
  for (let frame = 0; frame < buffer.length; frame += 1) {
    for (let channel = 0; channel < channels; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channelData[channel][frame]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }
  return wav
}

function concatenateBuffers(context, buffers) {
  const channels = Math.max(...buffers.map((buffer) => buffer.numberOfChannels))
  const length = buffers.reduce((sum, buffer) => sum + buffer.length, 0)
  const output = context.createBuffer(channels, length, buffers[0].sampleRate)

  let offset = 0
  buffers.forEach((buffer) => {
    for (let channel = 0; channel < channels; channel += 1) {
      const source = buffer.getChannelData(Math.min(channel, buffer.numberOfChannels - 1))
      output.getChannelData(channel).set(source, offset)
    }
    offset += buffer.length
  })
  return output
}

function App() {
  const canvasRef = useRef(null)
  const audioRef = useRef(null)
  const contextRef = useRef(null)
  const [tracks, setTracks] = useState([])
  const [stitchSegments, setStitchSegments] = useState([])
  const [buffer, setBuffer] = useState(null)
  const [audioUrl, setAudioUrl] = useState('')
  const [fileName, setFileName] = useState('')
  const [selection, setSelection] = useState([0, 0])
  const [playhead, setPlayhead] = useState(0)
  const [isPlaying, setIsPlaying] = useState(false)
  const [fadeSeconds, setFadeSeconds] = useState(1)
  const [volume, setVolume] = useState(100)
  const [busy, setBusy] = useState(false)
  const dragAnchorRef = useRef(null)

  useEffect(() => {
    if (!canvasRef.current || !buffer) return
    const canvas = canvasRef.current
    const context = canvas.getContext('2d')
    const ratio = window.devicePixelRatio || 1
    const width = canvas.clientWidth
    const height = canvas.clientHeight
    canvas.width = width * ratio
    canvas.height = height * ratio
    context.scale(ratio, ratio)

    const data = buffer.getChannelData(0)
    const step = Math.ceil(data.length / width)
    context.fillStyle = '#171a20'
    context.fillRect(0, 0, width, height)

    context.strokeStyle = '#555d68'
    context.globalAlpha = 0.45
    for (let tick = 0; tick <= 8; tick += 1) {
      const x = (tick / 8) * width
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, height)
      context.stroke()
    }
    context.globalAlpha = 1

    const startX = (selection[0] / buffer.duration) * width
    const endX = (selection[1] / buffer.duration) * width
    context.fillStyle = 'rgba(255, 184, 77, 0.16)'
    context.fillRect(startX, 0, endX - startX, height)

    context.beginPath()
    context.strokeStyle = '#f3c96a'
    context.lineWidth = 1
    for (let x = 0; x < width; x += 1) {
      let low = 1
      let high = -1
      for (let index = 0; index < step; index += 1) {
        const sample = data[(x * step) + index]
        if (sample !== undefined) {
          low = Math.min(low, sample)
          high = Math.max(high, sample)
        }
      }
      context.moveTo(x, (1 + low) * height * 0.5)
      context.lineTo(x, (1 + high) * height * 0.5)
    }
    context.stroke()

    const playheadX = (playhead / buffer.duration) * width
    context.strokeStyle = '#ffffff'
    context.lineWidth = 2
    context.beginPath()
    context.moveTo(playheadX, 0)
    context.lineTo(playheadX, height)
    context.stroke()
  }, [buffer, selection, playhead])

  const getContext = () => {
    if (!contextRef.current) {
      contextRef.current = new (window.AudioContext || window.webkitAudioContext)()
    }
    return contextRef.current
  }

  const importFiles = async (files) => {
    setBusy(true)
    try {
      const context = getContext()
      const decoded = []
      for (const file of files) {
        if (!file.type.startsWith('audio/') && !/\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name)) continue
        const arrayBuffer = await file.arrayBuffer()
        const audioBuffer = await context.decodeAudioData(arrayBuffer.slice(0))
        decoded.push({
          id: crypto.randomUUID(),
          name: file.name,
          buffer: audioBuffer,
          start: 0,
          end: audioBuffer.duration,
        })
      }
      if (!decoded.length) return
      setTracks((current) => [...current, ...decoded])
      if (!buffer) {
        setBuffer(decoded[0].buffer)
        setAudioUrl((current) => {
          if (current) URL.revokeObjectURL(current)
          return URL.createObjectURL(new Blob([audioBufferToWav(decoded[0].buffer)], { type: 'audio/wav' }))
        })
        setSelection([0, decoded[0].buffer.duration])
        setPlayhead(0)
      }
      setFileName(decoded[0].name)
    } catch (error) {
      window.alert(`Could not open the selected audio: ${error.message}`)
    } finally {
      setBusy(false)
    }
  }

  const replaceBuffer = (nextBuffer, name) => {
    setBuffer(nextBuffer)
    setAudioUrl((current) => {
      if (current) URL.revokeObjectURL(current)
      return URL.createObjectURL(new Blob([audioBufferToWav(nextBuffer)], { type: 'audio/wav' }))
    })
    setSelection([0, nextBuffer.duration])
    setPlayhead(0)
    setFileName(name)
  }

  const trimSelection = () => {
    if (!buffer) return
    const [start, end] = selection
    if (end <= start) return
    const startFrame = Math.floor(start * buffer.sampleRate)
    const endFrame = Math.ceil(end * buffer.sampleRate)
    const output = getContext().createBuffer(
      buffer.numberOfChannels,
      endFrame - startFrame,
      buffer.sampleRate,
    )
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      output.copyToChannel(buffer.getChannelData(channel).slice(startFrame, endFrame), channel)
    }
    replaceBuffer(output, fileName)
  }

  const reverseAudio = () => {
    if (!buffer) return
    const output = getContext().createBuffer(
      buffer.numberOfChannels,
      buffer.length,
      buffer.sampleRate,
    )
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const source = buffer.getChannelData(channel)
      const target = output.getChannelData(channel)
      for (let index = 0; index < source.length; index += 1) {
        target[index] = source[source.length - 1 - index]
      }
    }
    replaceBuffer(output, fileName)
  }

  const applyFade = () => {
    if (!buffer) return
    const output = getContext().createBuffer(
      buffer.numberOfChannels,
      buffer.length,
      buffer.sampleRate,
    )
    const fadeFrames = Math.min(buffer.length, Math.floor(fadeSeconds * buffer.sampleRate))
    for (let channel = 0; channel < buffer.numberOfChannels; channel += 1) {
      const source = buffer.getChannelData(channel)
      const target = output.getChannelData(channel)
      for (let index = 0; index < source.length; index += 1) {
        let gain = volume / 100
        if (fadeFrames > 0) {
          gain *= Math.min(1, index / fadeFrames)
          gain *= Math.min(1, (source.length - 1 - index) / fadeFrames)
        }
        target[index] = source[index] * gain
      }
    }
    replaceBuffer(output, fileName)
  }

  const mergeTracks = () => {
    if (tracks.length < 2) {
      window.alert('Import at least two tracks to merge.')
      return
    }
    const context = getContext()
    const buffers = tracks.map((track) => track.buffer)
    replaceBuffer(concatenateBuffers(context, buffers), 'mp3-garage-merged.mp3')
  }

  const sliceBuffer = (source, start, end) => {
    const startFrame = Math.max(0, Math.floor(start * source.sampleRate))
    const endFrame = Math.min(source.length, Math.ceil(end * source.sampleRate))
    if (endFrame <= startFrame) return null

    const output = getContext().createBuffer(
      source.numberOfChannels,
      endFrame - startFrame,
      source.sampleRate,
    )
    for (let channel = 0; channel < source.numberOfChannels; channel += 1) {
      output.copyToChannel(source.getChannelData(channel).slice(startFrame, endFrame), channel)
    }
    return output
  }

  const addSelectionToStitch = () => {
    if (!buffer) return
    const [start, end] = selection
    if (end - start < 0.01) {
      window.alert('Set a start and end range before adding to Stitch.')
      return
    }

    const segmentBuffer = sliceBuffer(buffer, start, end)
    if (!segmentBuffer) return
    setStitchSegments((current) => [
      ...current,
      {
        id: crypto.randomUUID(),
        name: fileName,
        start,
        end,
        buffer: segmentBuffer,
      },
    ])
  }

  const moveStitchSegment = (index, direction) => {
    setStitchSegments((current) => {
      const target = index + direction
      if (target < 0 || target >= current.length) return current
      const next = [...current]
      ;[next[index], next[target]] = [next[target], next[index]]
      return next
    })
  }

  const mergeStitch = () => {
    if (!stitchSegments.length) {
      window.alert('Add at least one selected range to Stitch.')
      return
    }
    replaceBuffer(
      concatenateBuffers(getContext(), stitchSegments.map((segment) => segment.buffer)),
      'mp3-garage-stitch.mp3',
    )
  }

  const togglePlayback = async () => {
    if (!audioRef.current) return
    if (isPlaying) {
      audioRef.current.pause()
      setIsPlaying(false)
    } else {
      await audioRef.current.play()
      setIsPlaying(true)
    }
  }

  const getCanvasTime = (event) => {
    if (!buffer) return 0
    const rect = event.currentTarget.getBoundingClientRect()
    const fraction = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width))
    return fraction * buffer.duration
  }

  const handleCanvasPointerDown = (event) => {
    if (!buffer) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const time = getCanvasTime(event)
    dragAnchorRef.current = time
    setSelection([time, time])
    setPlayhead(time)
  }

  const handleCanvasPointerMove = (event) => {
    if (!buffer || dragAnchorRef.current === null) return
    const time = getCanvasTime(event)
    setSelection([Math.min(dragAnchorRef.current, time), Math.max(dragAnchorRef.current, time)])
    setPlayhead(time)
  }

  const handleCanvasPointerUp = (event) => {
    if (!buffer) return
    const time = getCanvasTime(event)
    const start = Math.min(dragAnchorRef.current ?? time, time)
    const end = Math.max(dragAnchorRef.current ?? time, time)
    setSelection([start, end])
    dragAnchorRef.current = null
  }

  const exportMp3 = async () => {
    if (!buffer) return
    setBusy(true)
    try {
      const { Mp3Encoder } = await import('@breezystack/lamejs')
      const channels = Math.min(buffer.numberOfChannels, 2)
      const encoder = new Mp3Encoder(channels, buffer.sampleRate, 192)
      const left = floatTo16BitPCM(buffer.getChannelData(0))
      const right = channels === 2 ? floatTo16BitPCM(buffer.getChannelData(1)) : null
      const mp3Chunks = []
      const blockSize = 1152

      for (let offset = 0; offset < left.length; offset += blockSize) {
        const leftBlock = left.subarray(offset, offset + blockSize)
        const mp3Data = right
          ? encoder.encodeBuffer(leftBlock, right.subarray(offset, offset + blockSize))
          : encoder.encodeBuffer(leftBlock)
        if (mp3Data.length) mp3Chunks.push(mp3Data)
      }
      const end = encoder.flush()
      if (end.length) mp3Chunks.push(end)

      const blob = new Blob(mp3Chunks.map((chunk) => chunk), { type: 'audio/mpeg' })
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = `${fileName.replace(/\.[^.]+$/, '') || 'mp3-garage'}-edited.mp3`
      anchor.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      window.alert(`MP3 export failed: ${error.message}`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Waves size={20} /></div>
          <span>MP3 Garage</span>
        </div>
        <label className="import-button">
          <FolderOpen size={18} />
          <span>Import audio</span>
          <input
            type="file"
            accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
            multiple
            onChange={(event) => importFiles(Array.from(event.target.files))}
          />
        </label>
      </header>

      <section className="workspace">
        <div className="track-head">
          <div>
            <p className="eyebrow">Current track</p>
            <h1>{fileName || 'Untitled session'}</h1>
          </div>
          <div className="time-readout">
            <strong>{formatTime(playhead)}</strong>
            <span>/ {formatTime(buffer?.duration || 0)}</span>
          </div>
        </div>

        <div className={`waveform ${buffer ? '' : 'empty'}`}>
          {buffer ? (
            <canvas
              ref={canvasRef}
              onPointerDown={handleCanvasPointerDown}
              onPointerMove={handleCanvasPointerMove}
              onPointerUp={handleCanvasPointerUp}
              onPointerCancel={() => { dragAnchorRef.current = null }}
              aria-label="Audio waveform"
            />
          ) : (
            <label className="drop-zone">
              <div className="drop-icon"><Waves size={30} /></div>
              <strong>Drop a song here</strong>
              <span>MP3, WAV, M4A, AAC, OGG or FLAC</span>
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac"
                multiple
                onChange={(event) => importFiles(Array.from(event.target.files))}
              />
            </label>
          )}
        </div>

        {audioUrl && (
          <audio
            ref={audioRef}
            src={audioUrl}
            onEnded={() => setIsPlaying(false)}
            onTimeUpdate={(event) => setPlayhead(event.currentTarget.currentTime)}
          />
        )}

        <div className="transport">
          <button className="icon-button" title="Go to start" onClick={() => {
            if (audioRef.current) audioRef.current.currentTime = 0
            setPlayhead(0)
          }}><SkipBack size={18} /></button>
          <button className="play-button" title={isPlaying ? 'Pause' : 'Play'} onClick={togglePlayback}>
            {isPlaying ? <Pause size={23} fill="currentColor" /> : <Play size={23} fill="currentColor" />}
          </button>
          <div className="selection-readout selection-inputs">
            <label><span>Start</span><input type="number" min="0" max={buffer?.duration || 0} step="0.01" value={selection[0].toFixed(2)} onChange={(event) => setSelection(([, end]) => [Math.max(0, Math.min(Number(event.target.value), end)), end])} /></label>
            <span className="selection-dash">—</span>
            <label><span>End</span><input type="number" min="0" max={buffer?.duration || 0} step="0.01" value={selection[1].toFixed(2)} onChange={(event) => setSelection(([start]) => [start, Math.max(start, Math.min(Number(event.target.value), buffer?.duration || 0))])} /></label>
          </div>
        </div>

        <div className="tool-row">
          <button onClick={trimSelection} disabled={!buffer}><Scissors size={17} />Trim</button>
          <button onClick={reverseAudio} disabled={!buffer}><RotateCcw size={17} />Reverse</button>
          <button onClick={mergeTracks} disabled={tracks.length < 2}><Merge size={17} />Merge tracks</button>
          <button onClick={addSelectionToStitch} disabled={!buffer}><ListPlus size={17} />Add to Stitch</button>
          <button onClick={applyFade} disabled={!buffer}><WandSparkles size={17} />Fade & volume</button>
          <button className="export-button" onClick={exportMp3} disabled={!buffer || busy}><Download size={17} />{busy ? 'Working' : 'Export MP3'}</button>
        </div>

        <div className="settings-row">
          <label>
            <span><Volume2 size={15} /> Volume <b>{volume}%</b></span>
            <input type="range" min="0" max="150" value={volume} onChange={(event) => setVolume(Number(event.target.value))} />
          </label>
          <label>
            <span><WandSparkles size={15} /> Fade <b>{fadeSeconds}s</b></span>
            <input type="range" min="0" max="10" step="0.5" value={fadeSeconds} onChange={(event) => setFadeSeconds(Number(event.target.value))} />
          </label>
        </div>

        {stitchSegments.length > 0 && (
          <div className="stitch-list">
            <div className="stitch-head">
              <div>
                <p className="eyebrow">Stitch timeline</p>
                <span>{stitchSegments.length} segment{stitchSegments.length === 1 ? '' : 's'}</span>
              </div>
              <button onClick={mergeStitch}><Merge size={16} />Merge stitched audio</button>
            </div>
            {stitchSegments.map((segment, index) => (
              <div className="stitch-item" key={segment.id}>
                <span className="stitch-number">{String(index + 1).padStart(2, '0')}</span>
                <div className="stitch-copy">
                  <strong>{segment.name}</strong>
                  <em>{formatTime(segment.start)} - {formatTime(segment.end)}</em>
                </div>
                <button title="Move up" disabled={index === 0} onClick={() => moveStitchSegment(index, -1)}><ArrowUp size={16} /></button>
                <button title="Move down" disabled={index === stitchSegments.length - 1} onClick={() => moveStitchSegment(index, 1)}><ArrowDown size={16} /></button>
                <button title="Remove segment" onClick={() => setStitchSegments((current) => current.filter((item) => item.id !== segment.id))}><Trash2 size={16} /></button>
              </div>
            ))}
          </div>
        )}

        {tracks.length > 0 && (
          <div className="track-list">
            <div className="track-list-head">
              <span>Session tracks</span>
              <b>{tracks.length}</b>
              <button title="Clear tracks" onClick={() => { setTracks([]); setBuffer(null); setFileName('') }}><X size={15} /></button>
            </div>
            {tracks.map((track, index) => (
              <div className="track-item join-track-row" key={track.id}>
                <button className="join-track-select" onClick={() => {
                  setBuffer(track.buffer)
                  setAudioUrl((current) => {
                    if (current) URL.revokeObjectURL(current)
                    return URL.createObjectURL(new Blob([audioBufferToWav(track.buffer)], { type: 'audio/wav' }))
                  })
                  setSelection([track.start, track.end])
                  setPlayhead(track.start)
                  setFileName(track.name)
                }}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  <strong>{track.name}</strong>
                  <em>{formatTime(track.buffer.duration)}</em>
                </button>
                <div className="join-track-range">
                  <label>Start<input type="number" min="0" max={track.end} step="0.01" value={track.start.toFixed(2)} onChange={(event) => {
                    const start = Math.max(0, Math.min(Number(event.target.value), track.end))
                    setTracks((current) => current.map((item) => item.id === track.id ? { ...item, start } : item))
                    if (fileName === track.name) setSelection(([, end]) => [start, end])
                  }} /></label>
                  <label>End<input type="number" min={track.start} max={track.buffer.duration} step="0.01" value={track.end.toFixed(2)} onChange={(event) => {
                    const end = Math.max(track.start, Math.min(Number(event.target.value), track.buffer.duration))
                    setTracks((current) => current.map((item) => item.id === track.id ? { ...item, end } : item))
                    if (fileName === track.name) setSelection(([start]) => [start, end])
                  }} /></label>
                  <button onClick={() => {
                    const segmentBuffer = sliceBuffer(track.buffer, track.start, track.end)
                    if (!segmentBuffer) return
                    setStitchSegments((current) => [...current, { id: crypto.randomUUID(), name: track.name, start: track.start, end: track.end, buffer: segmentBuffer }])
                  }}><ListPlus size={15} />Add</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  )
}

function floatTo16BitPCM(samples) {
  const output = new Int16Array(samples.length)
  for (let index = 0; index < samples.length; index += 1) {
    const sample = Math.max(-1, Math.min(1, samples[index]))
    output[index] = sample < 0 ? sample * 0x8000 : sample * 0x7fff
  }
  return output
}

export default App
