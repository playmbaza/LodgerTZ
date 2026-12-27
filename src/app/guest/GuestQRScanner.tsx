import { tr, useUiLanguage, uiError } from "../../lib/i18n"
import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Camera, ImagePlus, ScanLine } from 'lucide-react'
import { lodgeIdFromQr } from '../../lib/lodgeQr'

type CameraStatus = 'requesting' | 'scanning' | 'unavailable'

const cameraMessage = (error: unknown) => {
  const name = error instanceof DOMException ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access was denied. Allow camera access or scan a QR photo.'
  if (name === 'NotFoundError') return 'No camera was found. Scan a QR photo instead.'
  return 'Camera unavailable. Retry or scan a QR photo.'
}

export function GuestQRScanner() {
  useUiLanguage()
  const navigate = useNavigate()
  const videoRef = useRef<HTMLVideoElement>(null)
  const mounted = useRef(false)
  const completed = useRef(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<CameraStatus>('requesting')
  const [cameraError, setCameraError] = useState('')
  const [scanError, setScanError] = useState('')
  const [photoBusy, setPhotoBusy] = useState(false)

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  const accept = useCallback((value: string) => {
    if (!mounted.current || completed.current) return false
    const lodgeId = lodgeIdFromQr(value, window.location.origin)
    if (!lodgeId) {
      setScanError('This is not a LodgeLedger lodge QR code.')
      return false
    }
    completed.current = true
    // Construct our own internal route; never visit a URL supplied by a QR.
    navigate('/guest/' + lodgeId, { replace: true })
    return true
  }, [navigate])

  useEffect(() => {
    let alive = true
    let stream: MediaStream | null = null
    let frame = 0
    let lastDecode = 0
    const video = videoRef.current
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const stop = () => {
      cancelAnimationFrame(frame)
      stream?.getTracks().forEach(track => track.stop())
      if (video && video.srcObject === stream) video.srcObject = null
    }
    async function start() {
      setStatus('requesting')
      setCameraError('')
      setScanError('')
      if (!navigator.mediaDevices?.getUserMedia || !video || !context) {
        setCameraError('Camera unavailable. Scan a QR photo or use your phone camera.')
        setStatus('unavailable')
        return
      }
      try {
        // Ask for the rear camera first, without excluding desktops or front-camera devices.
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
          audio: false,
        })
        if (!alive || completed.current) { stop(); return }
        const { default: decode } = await import('jsqr')
        if (!alive || completed.current) { stop(); return }
        video.srcObject = stream
        await video.play()
        if (!alive || completed.current) { stop(); return }
        setStatus('scanning')
        const scan = (now: number) => {
          if (!alive || completed.current) { stop(); return }
          if (video.readyState >= 2 && video.videoWidth && now - lastDecode >= 125) {
            lastDecode = now
            const scale = Math.min(1, 960 / Math.max(video.videoWidth, video.videoHeight))
            canvas.width = Math.max(1, Math.round(video.videoWidth * scale))
            canvas.height = Math.max(1, Math.round(video.videoHeight * scale))
            try {
              context.drawImage(video, 0, 0, canvas.width, canvas.height)
              const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
              const code = decode(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' })
              if (code && accept(code.data)) { stop(); return }
            } catch {
              // A transient camera frame can be unreadable; retry on the next frame.
            }
          }
          frame = requestAnimationFrame(scan)
        }
        frame = requestAnimationFrame(scan)
      } catch (error) {
        stop()
        if (alive && !completed.current) {
          setCameraError(cameraMessage(error))
          setStatus('unavailable')
        }
      }
    }
    void start()
    return () => { alive = false; stop() }
  }, [accept, attempt])

  const scanPhoto = async (file: File) => {
    if (photoBusy || completed.current) return
    if (!file.type.startsWith('image/') || file.size > 20 * 1024 * 1024) {
      setScanError('Choose a QR image smaller than 20 MB.')
      return
    }
    setPhotoBusy(true)
    setScanError('')
    const url = URL.createObjectURL(file)
    try {
      const image = new Image()
      await new Promise<void>((resolve, reject) => {
        image.onload = () => resolve()
        image.onerror = () => reject(new Error('Could not read this image.'))
        image.src = url
      })
      if (!mounted.current || completed.current) return
      const { default: decode } = await import('jsqr')
      if (!mounted.current || completed.current) return
      const canvas = document.createElement('canvas')
      const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight))
      canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
      canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) throw new Error('Could not read this image.')
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height)
      const code = decode(pixels.data, pixels.width, pixels.height, { inversionAttempts: 'attemptBoth' })
      if (!code) setScanError('No QR code found. Try a clearer photo.')
      else accept(code.data)
    } catch {
      if (mounted.current && !completed.current) setScanError('Could not read this image. Try another photo.')
    } finally {
      URL.revokeObjectURL(url)
      if (mounted.current) setPhotoBusy(false)
    }
  }

  return <div className="guest-qr-scanner">
    <div className={'guest-camera-preview ' + (status !== 'scanning' ? 'camera-inactive' : '')}>
      <video ref={videoRef} autoPlay playsInline muted aria-label={tr("Lodge QR camera preview")} />
      {status === 'scanning' ? <div className="guest-camera-target" aria-hidden="true"><ScanLine size={30}/></div> :
        <div className="guest-camera-placeholder"><Camera size={36}/><span>{status === 'requesting' ? tr("Opening camera…") : tr("Camera unavailable")}</span></div>}
    </div>
    {status === 'scanning' && <p className="guest-small scanner-status" role="status">{tr("Point at the lodge QR code.")}</p>}
    {cameraError && <p className="guest-notice" role="status">{uiError(cameraError)}</p>}
    {scanError && <p className="form-error" role="alert">{scanError}</p>}
    {status === 'unavailable' && <button type="button" className="primary wide" onClick={() => setAttempt(n => n + 1)}><Camera size={18}/>{" " + tr("Open camera")}</button>}
    <input ref={fileInput} type="file" accept="image/*" capture="environment" aria-label={tr("Scan QR photo")} className="guest-qr-file" onChange={event => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (file) void scanPhoto(file)
    }}/>
    <button type="button" className="secondary wide" disabled={photoBusy} onClick={() => fileInput.current?.click()}><ImagePlus size={18}/>{photoBusy ? tr("Reading QR…") : tr("Scan QR photo")}</button>
    {status !== 'scanning' && <p className="guest-small">{tr("You can also scan the lodge QR with your phone’s camera app.")}</p>}
  </div>
}
