// Gera um MP4 H.264 + AAC pesado (ruído, ~10 Mbit/s) para o autoteste do Taliesin: swift tools/video-longo.swift saida.mp4 segundos [inicio|fim]
// O último argumento é o lugar do índice (moov): "inicio" como nos vídeos da web, "fim" como os gravados por câmera.
import AVFoundation
let a = CommandLine.arguments, url = URL(fileURLWithPath: a[1]), seg = Int(a[2])!, W = 1280, H = 720, FPS = 30
try? FileManager.default.removeItem(at: url)
let w = try! AVAssetWriter(outputURL: url, fileType: .mp4)
w.shouldOptimizeForNetworkUse = a.count > 3 && a[3] == "inicio"
let v = AVAssetWriterInput(mediaType: .video, outputSettings: [AVVideoCodecKey: AVVideoCodecType.h264, AVVideoWidthKey: W, AVVideoHeightKey: H,
  AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: 10_000_000]])
let pool = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: v, sourcePixelBufferAttributes: [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA, kCVPixelBufferWidthKey as String: W, kCVPixelBufferHeightKey as String: H])
let s = AVAssetWriterInput(mediaType: .audio, outputSettings: [AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: 44100, AVNumberOfChannelsKey: 1, AVEncoderBitRateKey: 96000])
v.expectsMediaDataInRealTime = true; s.expectsMediaDataInRealTime = true // sem isto, uma trilha espera a outra e o gerador para
w.add(v); w.add(s); w.startWriting(); w.startSession(atSourceTime: .zero)
var fmt: CMAudioFormatDescription?
var d = AudioStreamBasicDescription(mSampleRate: 44100, mFormatID: kAudioFormatLinearPCM, mFormatFlags: kAudioFormatFlagIsSignedInteger | kAudioFormatFlagIsPacked, mBytesPerPacket: 2, mFramesPerPacket: 1, mBytesPerFrame: 2, mChannelsPerFrame: 1, mBitsPerChannel: 16, mReserved: 0)
CMAudioFormatDescriptionCreate(allocator: nil, asbd: &d, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil, extensions: nil, formatDescriptionOut: &fmt)
// nada de esperar para sempre: falha em 10 s
func esperar(_ i: AVAssetWriterInput) { for _ in 0..<10_000 where !i.isReadyForMoreMediaData { usleep(1000) }; if !i.isReadyForMoreMediaData { print("gerador parado"); exit(1) } }
let ruido = [UInt32](repeating: 0, count: W * H * 2).map { _ in UInt32.random(in: 0...0x00FF_FFFF) | 0xFF00_0000 }
for q in 0..<(seg * FPS) {
  esperar(v)
  var pb: CVPixelBuffer?
  CVPixelBufferPoolCreatePixelBuffer(nil, pool.pixelBufferPool!, &pb)
  CVPixelBufferLockBaseAddress(pb!, [])
  let base = CVPixelBufferGetBaseAddress(pb!)!, passo = CVPixelBufferGetBytesPerRow(pb!)
  let desl = Int.random(in: 0..<(W * H - 1))
  for y in 0..<H { ruido.withUnsafeBytes { memcpy(base + y * passo, $0.baseAddress! + (desl + y * W) * 4 % (W * H * 4), W * 4) } }
  CVPixelBufferUnlockBaseAddress(pb!, [])
  pool.append(pb!, withPresentationTime: CMTime(value: CMTimeValue(q), timescale: CMTimeScale(FPS)))
  if q % FPS == 0 { // um segundo de som por vez
    var pcm = (0..<44100).map { Int16(3000 * sin(Double($0) * 2 * .pi * 220 / 44100)) }
    var bb: CMBlockBuffer?, sb: CMSampleBuffer?
    CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: 88200, blockAllocator: nil, customBlockSource: nil, offsetToData: 0, dataLength: 88200, flags: 0, blockBufferOut: &bb)
    CMBlockBufferReplaceDataBytes(with: &pcm, blockBuffer: bb!, offsetIntoDestination: 0, dataLength: 88200)
    CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: bb!, formatDescription: fmt!, sampleCount: 44100, presentationTimeStamp: CMTime(value: CMTimeValue(q / FPS * 44100), timescale: 44100), packetDescriptions: nil, sampleBufferOut: &sb)
    esperar(s)
    s.append(sb!)
  }
}
v.markAsFinished(); s.markAsFinished()
let fim = DispatchSemaphore(value: 0)
w.finishWriting { fim.signal() }
fim.wait()
if w.status != .completed { print("falhou: \(String(describing: w.error))"); exit(1) }
