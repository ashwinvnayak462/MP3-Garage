const $ = (selector) => document.querySelector(selector)
const elements = {
  fileInput: $('#file-input'),
  chooseFiles: $('#choose-files'),
  dropZone: $('#drop-zone'),
  trackList: $('#track-list'),
  emptyTracks: $('#empty-tracks'),
  trackCount: $('#track-count'),
  status: $('#status-message'),
  crossfade: $('#crossfade'),
  crossfadeValue: $('#crossfade-value'),
  gap: $('#silence-gap'),
  gapValue: $('#gap-value'),
  format: $('#output-format'),
  bitrate: $('#bitrate'),
  bitrateLabel: $('#bitrate-label'),
  extension: $('#file-extension'),
  outputName: $('#output-name'),
  join: $('#join-button'),
  progressWrap: $('#export-progress-wrap'),
  progress: $('#export-progress'),
  progressLabel: $('#progress-label'),
  progressPercent: $('#progress-percent'),
  result: $('#result-panel'),
  player: $('#result-player'),
  download: $('#download-link'),
  install: $('#install-button'),
  iosHint: $('#ios-install-hint'),
}

const audioContext = new (window.AudioContext || window.webkitAudioContext)()
let tracks = []
let preview = null
let worker = null
let deferredInstallPrompt = null
let resultUrl = ''
let draggingTrackId = null

const formatTime = (seconds) => {
  const safe = Math.max(0, Number(seconds) || 0)
  const minutes = Math.floor(safe / 60)
  return `${minutes}:${(safe % 60).toFixed(2).padStart(5, '0')}`
}

const setStatus = (message, isError = false) => {
  elements.status.textContent = message
  elements.status.classList.toggle('is-error', isError)
}

const escapeAttribute = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character])

const createTrack = async (file) => {
  const supportedExtension = /\.(mp3|wav|m4a|aac|ogg|flac|webm|opus)$/i.test(file.name)
  if (!file.type.startsWith('audio/') && !supportedExtension) {
    throw new Error(`${file.name}: this does not look like an audio file.`)
  }
  const data = await file.arrayBuffer()
  let buffer
  try {
    buffer = await audioContext.decodeAudioData(data)
  } catch {
    throw new Error(`${file.name}: this browser could not decode the file. It may be corrupt or use an unsupported audio codec.`)
  }
  return {
    id: crypto.randomUUID(),
    name: file.name,
    buffer,
    duration: buffer.duration,
    start: 0,
    end: buffer.duration,
    volume: 1,
  }
}

const addFiles = async (fileList) => {
  const files = Array.from(fileList || [])
  if (!files.length) return
  setStatus(`Reading ${files.length} file${files.length === 1 ? '' : 's'}...`)
  let added = 0
  const errors = []
  for (const file of files) {
    try {
      const track = await createTrack(file)
      tracks.push(track)
      added += 1
      renderTracks()
      setStatus(`Added ${track.name}`)
    } catch (error) {
      errors.push(error.message || `Could not decode ${file.name}.`)
    }
  }
  if (errors.length) setStatus(errors.join(' '), true)
  else if (added) setStatus(`${added} track${added === 1 ? '' : 's'} ready to arrange.`)
  elements.fileInput.value = ''
}

const waveformMarkup = (track) => `<canvas class="waveform" data-waveform="${track.id}" aria-label="Waveform for ${escapeAttribute(track.name)}"></canvas>`

const renderTracks = () => {
  elements.emptyTracks.hidden = tracks.length > 0
  elements.trackCount.textContent = `${tracks.length} TRACK${tracks.length === 1 ? '' : 'S'}`
  elements.join.disabled = tracks.length < 2 || Boolean(worker)
  elements.trackList.innerHTML = tracks.map((track, index) => `
    <li class="track-card" data-track-id="${track.id}" draggable="false">
      <div class="track-top">
        <button class="drag-handle" type="button" title="Drag to reorder" aria-label="Drag ${escapeAttribute(track.name)} to reorder" data-action="drag" draggable="true">⠿</button>
        <div class="track-meta"><span class="track-name" title="${escapeAttribute(track.name)}">${escapeAttribute(track.name)}</span><span class="track-duration">${formatTime(track.duration)} total · ${formatTime(track.end - track.start)} selected</span></div>
        <div class="track-actions">
          <button class="icon-button" type="button" data-action="preview" aria-label="${preview?.id === track.id ? 'Stop preview' : 'Preview'} ${escapeAttribute(track.name)}" title="${preview?.id === track.id ? 'Stop preview' : 'Preview track'}">${preview?.id === track.id ? 'Ⅱ' : '▶'}</button>
          <button class="icon-button" type="button" data-action="up" aria-label="Move ${escapeAttribute(track.name)} up" title="Move up" ${index === 0 ? 'disabled' : ''}>↑</button>
          <button class="icon-button" type="button" data-action="down" aria-label="Move ${escapeAttribute(track.name)} down" title="Move down" ${index === tracks.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="icon-button remove" type="button" data-action="remove" aria-label="Remove ${escapeAttribute(track.name)}" title="Remove track">×</button>
        </div>
      </div>
      ${waveformMarkup(track)}
      <div class="track-controls">
        <label class="range-control"><span class="range-heading"><span>Start</span><output data-output="start">${formatTime(track.start)}</output></span><input type="range" min="0" max="${track.duration}" step="0.01" value="${track.start}" aria-label="Start trim for ${escapeAttribute(track.name)}" data-range="start"></label>
        <label class="range-control"><span class="range-heading"><span>End</span><output data-output="end">${formatTime(track.end)}</output></span><input type="range" min="0" max="${track.duration}" step="0.01" value="${track.end}" aria-label="End trim for ${escapeAttribute(track.name)}" data-range="end"></label>
        <label class="range-control volume-control"><span class="range-heading"><span>Volume</span><output data-output="volume">${Math.round(track.volume * 100)}%</output></span><input type="range" min="0" max="1.5" step="0.01" value="${track.volume}" aria-label="Volume for ${escapeAttribute(track.name)}" data-range="volume"></label>
      </div>
    </li>`).join('')
  requestAnimationFrame(drawWaveforms)
}

const drawWaveforms = () => {
  for (const canvas of elements.trackList.querySelectorAll('canvas[data-waveform]')) {
    const track = tracks.find((item) => item.id === canvas.dataset.waveform)
    if (!track) continue
    const rect = canvas.getBoundingClientRect()
    if (!rect.width) continue
    const ratio = window.devicePixelRatio || 1
    canvas.width = Math.floor(rect.width * ratio)
    canvas.height = Math.floor(rect.height * ratio)
    const context = canvas.getContext('2d')
    context.scale(ratio, ratio)
    const width = rect.width
    const height = rect.height
    context.fillStyle = '#222722'
    context.fillRect(0, 0, width, height)
    const data = track.buffer.getChannelData(0)
    const samplesPerPixel = Math.max(1, Math.floor(data.length / width))
    context.strokeStyle = '#f2b51d'
    context.lineWidth = 1
    context.beginPath()
    for (let x = 0; x < width; x += 1) {
      const begin = x * samplesPerPixel
      const finish = Math.min(data.length, begin + samplesPerPixel)
      const stride = Math.max(1, Math.floor((finish - begin) / 1024))
      let low = 1
      let high = -1
      for (let index = begin; index < finish; index += stride) {
        low = Math.min(low, data[index])
        high = Math.max(high, data[index])
      }
      context.moveTo(x + 0.5, (1 + low) * height / 2)
      context.lineTo(x + 0.5, (1 + high) * height / 2)
    }
    context.stroke()
    const startX = track.start / track.duration * width
    const endX = track.end / track.duration * width
    context.fillStyle = 'rgba(242, 169, 0, .14)'
    context.fillRect(startX, 0, endX - startX, height)
    context.strokeStyle = '#fff'
    context.setLineDash([3, 3])
    for (const x of [startX, endX]) {
      context.beginPath()
      context.moveTo(x, 0)
      context.lineTo(x, height)
      context.stroke()
    }
    context.setLineDash([])
  }
}

const stopPreview = () => {
  if (!preview) return
  try { preview.source.stop() } catch { /* The source may have ended already. */ }
  preview = null
  renderTracks()
}

const startPreview = async (track) => {
  if (preview?.id === track.id) {
    stopPreview()
    return
  }
  stopPreview()
  await audioContext.resume()
  const source = audioContext.createBufferSource()
  const gain = audioContext.createGain()
  source.buffer = track.buffer
  gain.gain.value = track.volume
  source.connect(gain).connect(audioContext.destination)
  preview = { id: track.id, source }
  source.onended = () => {
    if (preview?.source === source) {
      preview = null
      renderTracks()
    }
  }
  source.start(0, track.start, Math.max(0.01, track.end - track.start))
  renderTracks()
}

const reorderTrack = (trackId, direction) => {
  const index = tracks.findIndex((track) => track.id === trackId)
  const target = index + direction
  if (index < 0 || target < 0 || target >= tracks.length) return
  ;[tracks[index], tracks[target]] = [tracks[target], tracks[index]]
  renderTracks()
}

const updateRange = (event) => {
  const input = event.target.closest('input[data-range]')
  if (!input) return
  const card = input.closest('[data-track-id]')
  const track = tracks.find((item) => item.id === card?.dataset.trackId)
  if (!track) return
  const range = input.dataset.range
  const value = Number(input.value)
  if (range === 'start') {
    track.start = Math.min(value, track.end - 0.01)
    input.value = track.start
    card.querySelector('[data-output="start"]').textContent = formatTime(track.start)
  } else if (range === 'end') {
    track.end = Math.max(value, track.start + 0.01)
    input.value = track.end
    card.querySelector('[data-output="end"]').textContent = formatTime(track.end)
  } else {
    track.volume = value
    card.querySelector('[data-output="volume"]').textContent = `${Math.round(value * 100)}%`
  }
  card.querySelector('.track-duration').textContent = `${formatTime(track.duration)} total · ${formatTime(track.end - track.start)} selected`
  drawWaveforms()
  elements.result.hidden = true
}

const safeOutputName = () => {
  const name = elements.outputName.value.trim().replace(/[\\/:*?"<>|]/g, '-').replace(/\.+$/g, '')
  return name || 'my-audio-join'
}

const runExport = async () => {
  if (tracks.length < 2 || worker) return
  const format = elements.format.value
  const transfer = []
  elements.result.hidden = true
  elements.progressWrap.hidden = false
  elements.progress.value = 0
  elements.progress.textContent = '0%'
  elements.progressPercent.textContent = '0%'
  elements.progressLabel.textContent = 'Preparing tracks...'
  elements.join.disabled = true
  setStatus('Working locally on this device...')

  try {
    const workerTracks = []
    let totalFrames = 0
    for (const track of tracks) totalFrames += Math.ceil((track.end - track.start) * track.buffer.sampleRate)
    let copiedFrames = 0
    const framesPerChunk = Math.max(1, audioContext.sampleRate * 10)

    for (const track of tracks) {
      const first = Math.floor(track.start * track.buffer.sampleRate)
      const last = Math.min(track.buffer.length, Math.ceil(track.end * track.buffer.sampleRate))
      if (last <= first) throw new Error(`${track.name} has an empty selected range.`)
      const channels = []
      for (let channel = 0; channel < Math.min(track.buffer.numberOfChannels, 2); channel += 1) {
        const source = track.buffer.getChannelData(channel)
        const copy = new Float32Array(last - first)
        for (let offset = first; offset < last; offset += framesPerChunk) {
          const end = Math.min(last, offset + framesPerChunk)
          copy.set(source.subarray(offset, end), offset - first)
          if (channel === 0) {
            copiedFrames += end - offset
            const percent = totalFrames ? Math.floor(copiedFrames / totalFrames * 8) : 0
            elements.progress.value = percent
            elements.progress.textContent = `${percent}%`
            elements.progressPercent.textContent = `${percent}%`
            elements.progressLabel.textContent = 'Preparing audio data...'
            await new Promise((resolve) => setTimeout(resolve, 0))
          }
        }
        channels.push(copy)
        transfer.push(copy.buffer)
      }
      workerTracks.push({ channels, volume: track.volume })
    }

    worker = new Worker(new URL('./worker.js', import.meta.url))
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        elements.progress.value = data.percent
        elements.progress.textContent = `${data.percent}%`
        elements.progressPercent.textContent = `${data.percent}%`
        elements.progressLabel.textContent = data.label
        return
      }
      if (data.type === 'error') {
        finishExportError(data.message)
        return
      }
      if (data.type === 'complete') {
        const blob = new Blob([data.bytes], { type: data.mime })
        if (resultUrl) URL.revokeObjectURL(resultUrl)
        resultUrl = URL.createObjectURL(blob)
        const extension = format === 'wav' ? 'wav' : 'mp3'
        elements.download.href = resultUrl
        elements.download.download = `${safeOutputName()}.${extension}`
        elements.player.src = resultUrl
        elements.result.hidden = false
        elements.progress.value = 100
        elements.progress.textContent = '100%'
        elements.progressPercent.textContent = '100%'
        elements.progressLabel.textContent = 'Export ready'
        setStatus('Your joined file is ready to preview and download.')
        worker.terminate()
        worker = null
        elements.join.disabled = tracks.length < 2
      }
    }
    worker.onerror = (event) => finishExportError(event.message || 'The audio worker stopped unexpectedly.')
    worker.postMessage({
      type: 'export',
      tracks: workerTracks,
      sampleRate: audioContext.sampleRate,
      crossfadeSeconds: Number(elements.crossfade.value),
      gapSeconds: Number(elements.gap.value),
      format,
      bitrate: Number(elements.bitrate.value),
    }, transfer)
  } catch (error) {
    finishExportError(error.message || 'Unable to start the audio export.')
  }
}

const finishExportError = (message) => {
  worker?.terminate()
  worker = null
  elements.join.disabled = tracks.length < 2
  elements.progressWrap.hidden = true
  setStatus(message, true)
}

elements.chooseFiles.addEventListener('click', () => elements.fileInput.click())
elements.dropZone.addEventListener('click', (event) => {
  if (event.target !== elements.fileInput) elements.fileInput.click()
})
elements.dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    elements.fileInput.click()
  }
})
elements.fileInput.addEventListener('change', () => addFiles(elements.fileInput.files))
for (const eventName of ['dragenter', 'dragover']) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault()
    elements.dropZone.classList.add('is-over')
  })
}
for (const eventName of ['dragleave', 'drop']) {
  elements.dropZone.addEventListener(eventName, (event) => {
    event.preventDefault()
    elements.dropZone.classList.remove('is-over')
  })
}
elements.dropZone.addEventListener('drop', (event) => addFiles(event.dataTransfer.files))
elements.trackList.addEventListener('input', updateRange)
elements.trackList.addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!button) return
  const card = button.closest('[data-track-id]')
  const track = tracks.find((item) => item.id === card?.dataset.trackId)
  if (!track) return
  switch (button.dataset.action) {
    case 'preview':
      try { await startPreview(track) } catch (error) { setStatus(`Preview failed: ${error.message}`, true) }
      break
    case 'up': reorderTrack(track.id, -1); break
    case 'down': reorderTrack(track.id, 1); break
    case 'remove':
      if (preview?.id === track.id) stopPreview()
      tracks = tracks.filter((item) => item.id !== track.id)
      renderTracks()
      setStatus(`Removed ${track.name}`)
      break
  }
})
elements.trackList.addEventListener('dragstart', (event) => {
  const handle = event.target.closest('[data-action="drag"]')
  const card = handle?.closest('[data-track-id]')
  if (!card) return event.preventDefault()
  draggingTrackId = card.dataset.trackId
  card.classList.add('is-dragging')
  event.dataTransfer.effectAllowed = 'move'
  event.dataTransfer.setData('text/plain', draggingTrackId)
})
elements.trackList.addEventListener('dragend', () => {
  elements.trackList.querySelector('.is-dragging')?.classList.remove('is-dragging')
  draggingTrackId = null
})
elements.trackList.addEventListener('dragover', (event) => {
  if (event.target.closest('[data-track-id]')) event.preventDefault()
})
elements.trackList.addEventListener('drop', (event) => {
  const targetCard = event.target.closest('[data-track-id]')
  const from = tracks.findIndex((track) => track.id === draggingTrackId)
  const to = tracks.findIndex((track) => track.id === targetCard?.dataset.trackId)
  if (from < 0 || to < 0 || from === to) return
  event.preventDefault()
  const [moved] = tracks.splice(from, 1)
  tracks.splice(to, 0, moved)
  renderTracks()
})
elements.crossfade.addEventListener('input', () => { elements.crossfadeValue.value = `${Number(elements.crossfade.value).toFixed(1)} sec` })
elements.gap.addEventListener('input', () => { elements.gapValue.value = `${Number(elements.gap.value).toFixed(1)} sec` })
elements.format.addEventListener('change', () => {
  const isMp3 = elements.format.value === 'mp3'
  elements.bitrate.hidden = !isMp3
  elements.bitrateLabel.hidden = !isMp3
  elements.extension.textContent = isMp3 ? '.mp3' : '.wav'
})
elements.join.addEventListener('click', () => {
  runExport().catch((error) => finishExportError(error.message || 'Unable to prepare audio for export.'))
})

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  deferredInstallPrompt = event
  elements.install.hidden = false
})
elements.install.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return
  deferredInstallPrompt.prompt()
  await deferredInstallPrompt.userChoice
  deferredInstallPrompt = null
  elements.install.hidden = true
})
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null
  elements.install.hidden = true
  setStatus('MP3 Garage is installed.')
})
const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent)
const isStandalone = navigator.standalone || window.matchMedia('(display-mode: standalone)').matches
if (isIos && !isStandalone) elements.iosHint.hidden = false

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register(new URL('./sw.js', import.meta.url), { scope: new URL('./', import.meta.url).pathname })
    .catch((error) => console.warn('Offline support could not be enabled:', error))
}

const steps = [...document.querySelectorAll('.step')]
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver((entries) => {
    const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0]
    if (!visible) return
    const activeId = steps.find((step) => step.hash === `#${visible.target.id}`)
    if (activeId) {
      steps.forEach((step) => step.classList.toggle('is-current', step === activeId))
    }
  }, { rootMargin: '-15% 0px -65% 0px', threshold: [0, .15, .4] })
  for (const step of steps) observer.observe(document.querySelector(step.hash))
}

window.addEventListener('resize', drawWaveforms)
renderTracks()
