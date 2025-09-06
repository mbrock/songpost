import { h, render, Component } from 'https://esm.sh/preact@10.19.3';
import { useState, useEffect, useRef } from 'https://esm.sh/preact@10.19.3/hooks';

// Load transcription data
let transcriptionData = null;

fetch('./transcription.json')
    .then(res => res.json())
    .then(data => {
        transcriptionData = data;
        // Fix timing issues
        const words = data.words || [];
        for (let i = 0; i < words.length; i++) {
            if (i < words.length - 1 && words[i].end === words[i].start) {
                words[i].end = words[i + 1].start;
            } else if (words[i].end === words[i].start) {
                words[i].end = words[i].start + 0.3;
            }
        }
    });

function App() {
    const [currentWordIndex, setCurrentWordIndex] = useState(-1);
    const [isPlaying, setIsPlaying] = useState(false);
    const [isRecording, setIsRecording] = useState(false);
    const [recordingStatus, setRecordingStatus] = useState('');
    const audioRef = useRef(null);
    const canvasRef = useRef(null);
    const visualizerRef = useRef(null);
    const lyricsRef = useRef(null);
    const mediaRecorderRef = useRef(null);
    const recordedChunksRef = useRef([]);
    const audioContextRef = useRef(null);
    const analyserRef = useRef(null);
    const animationRef = useRef(null);

    useEffect(() => {
        // Set up audio context and analyser for spectrum visualization
        if (audioRef.current && !audioContextRef.current) {
            const audioContext = new (window.AudioContext || window.webkitAudioContext)();
            const analyser = audioContext.createAnalyser();
            analyser.fftSize = 256;
            
            const source = audioContext.createMediaElementSource(audioRef.current);
            source.connect(analyser);
            analyser.connect(audioContext.destination);
            
            audioContextRef.current = audioContext;
            analyserRef.current = analyser;
        }
    }, []);

    useEffect(() => {
        if (!audioRef.current || !transcriptionData) return;

        const audio = audioRef.current;
        
        const handleTimeUpdate = () => {
            const currentTime = audio.currentTime;
            const words = transcriptionData.words || [];
            
            // Find current word index based on time
            const index = words.findIndex(w => 
                currentTime >= w.start && currentTime < w.end
            );
            
            setCurrentWordIndex(index);
            
            // Auto-scroll to keep current word in view
            if (index >= 0 && lyricsRef.current) {
                const wordElements = lyricsRef.current.querySelectorAll('.word');
                if (wordElements[index]) {
                    const element = wordElements[index];
                    const container = lyricsRef.current;
                    const elementRect = element.getBoundingClientRect();
                    const containerRect = container.getBoundingClientRect();
                    
                    // Check if element is out of view
                    if (elementRect.bottom > containerRect.bottom - 100 || 
                        elementRect.top < containerRect.top + 100) {
                        element.scrollIntoView({ 
                            behavior: 'smooth', 
                            block: 'center',
                            inline: 'center'
                        });
                    }
                }
            }
        };

        audio.addEventListener('timeupdate', handleTimeUpdate);
        return () => audio.removeEventListener('timeupdate', handleTimeUpdate);
    }, [transcriptionData]);

    useEffect(() => {
        if (isPlaying && canvasRef.current && analyserRef.current) {
            drawSpectrum();
        } else if (animationRef.current) {
            cancelAnimationFrame(animationRef.current);
        }
    }, [isPlaying]);

    const drawSpectrum = () => {
        if (!canvasRef.current || !analyserRef.current) return;

        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        const analyser = analyserRef.current;
        
        const bufferLength = analyser.frequencyBinCount;
        const dataArray = new Uint8Array(bufferLength);
        
        const draw = () => {
            animationRef.current = requestAnimationFrame(draw);
            
            analyser.getByteFrequencyData(dataArray);
            
            // Create gradient background
            const gradient = ctx.createLinearGradient(0, canvas.height, 0, 0);
            gradient.addColorStop(0, 'rgb(0, 0, 0)');
            gradient.addColorStop(0.5, 'rgb(0, 0, 50)');
            gradient.addColorStop(1, 'rgb(0, 0, 100)');
            
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            
            // Draw spectrum bars
            const barWidth = (canvas.width / bufferLength) * 2.5;
            let x = 0;
            
            for (let i = 0; i < bufferLength; i++) {
                const barHeight = (dataArray[i] / 255) * canvas.height * 0.7;
                
                // Color based on frequency and intensity
                const hue = (i / bufferLength) * 360;
                const saturation = 100;
                const lightness = 50 + (dataArray[i] / 255) * 30;
                
                ctx.fillStyle = `hsl(${hue}, ${saturation}%, ${lightness}%)`;
                ctx.fillRect(x, canvas.height - barHeight, barWidth, barHeight);
                
                x += barWidth + 1;
            }
        };
        
        draw();
    };

    const handlePlayPause = () => {
        if (!audioRef.current) return;
        
        if (isPlaying) {
            audioRef.current.pause();
        } else {
            if (audioContextRef.current?.state === 'suspended') {
                audioContextRef.current.resume();
            }
            audioRef.current.play();
        }
        setIsPlaying(!isPlaying);
    };

    const startRecording = async () => {
        if (!visualizerRef.current) return;

        try {
            // Request display-capture with restrictOwnAudio for Element Capture
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                    displaySurface: 'browser',
                },
                audio: true,
                preferCurrentTab: true,
            });

            // Use Region Capture API if available to capture just the visualizer element
            if (stream.getVideoTracks()[0].cropTo) {
                const cropTarget = await CropTarget.fromElement(visualizerRef.current);
                await stream.getVideoTracks()[0].cropTo(cropTarget);
            }

            const mediaRecorder = new MediaRecorder(stream, {
                mimeType: 'video/webm;codecs=vp9,opus'
            });

            mediaRecorderRef.current = mediaRecorder;
            recordedChunksRef.current = [];

            mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    recordedChunksRef.current.push(event.data);
                }
            };

            mediaRecorder.onstop = () => {
                const blob = new Blob(recordedChunksRef.current, {
                    type: 'video/webm'
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'not-my-fault-lyrics.webm';
                a.click();
                URL.revokeObjectURL(url);
                
                // Stop all tracks
                stream.getTracks().forEach(track => track.stop());
                setRecordingStatus('Recording saved!');
                setTimeout(() => setRecordingStatus(''), 3000);
            };

            mediaRecorder.start();
            setIsRecording(true);
            setRecordingStatus('Recording...');

            // Auto-play the audio when recording starts
            if (!isPlaying) {
                audioRef.current.currentTime = 0;
                handlePlayPause();
            }
        } catch (err) {
            console.error('Error starting recording:', err);
            setRecordingStatus('Error: ' + err.message);
        }
    };

    const stopRecording = () => {
        if (mediaRecorderRef.current && isRecording) {
            mediaRecorderRef.current.stop();
            setIsRecording(false);
            if (isPlaying) {
                handlePlayPause();
            }
        }
    };

    const autoRecordFullSong = async () => {
        if (!audioRef.current || !visualizerRef.current) return;
        
        try {
            // Reset audio to start and reset word highlighting
            audioRef.current.currentTime = 0;
            setCurrentWordIndex(-1);
            
            // Start recording
            const stream = await navigator.mediaDevices.getDisplayMedia({
                video: {
                    displaySurface: 'browser',
                },
                audio: true,
                preferCurrentTab: true,
            });

            // Use Region Capture API if available
            if (stream.getVideoTracks()[0].cropTo) {
                const cropTarget = await CropTarget.fromElement(visualizerRef.current);
                await stream.getVideoTracks()[0].cropTo(cropTarget);
            }

            const mediaRecorder = new MediaRecorder(stream, {
                mimeType: 'video/webm;codecs=vp9,opus'
            });

            mediaRecorderRef.current = mediaRecorder;
            recordedChunksRef.current = [];

            mediaRecorder.ondataavailable = (event) => {
                if (event.data.size > 0) {
                    recordedChunksRef.current.push(event.data);
                }
            };

            mediaRecorder.onstop = () => {
                const blob = new Blob(recordedChunksRef.current, {
                    type: 'video/webm'
                });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'not-my-fault-lyrics.webm';
                a.click();
                URL.revokeObjectURL(url);
                
                // Stop all tracks
                stream.getTracks().forEach(track => track.stop());
                setRecordingStatus('Recording saved!');
                setTimeout(() => setRecordingStatus(''), 3000);
            };

            // Set up audio ended listener to stop recording
            const handleAudioEnded = () => {
                if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
                    mediaRecorderRef.current.stop();
                    setIsRecording(false);
                    setIsPlaying(false);
                    audioRef.current.removeEventListener('ended', handleAudioEnded);
                }
            };
            
            audioRef.current.addEventListener('ended', handleAudioEnded);

            // Start recording and playing
            mediaRecorder.start();
            setIsRecording(true);
            setRecordingStatus('Recording full song...');
            
            // Start playback after a small delay to ensure recording is ready
            setTimeout(() => {
                if (audioContextRef.current?.state === 'suspended') {
                    audioContextRef.current.resume();
                }
                audioRef.current.play();
                setIsPlaying(true);
            }, 500);
            
        } catch (err) {
            console.error('Error starting auto recording:', err);
            setRecordingStatus('Error: ' + err.message);
        }
    };

    return h('div', null, [
        h('div', { 
            id: 'visualizer', 
            ref: visualizerRef,
            className: isRecording ? 'recording' : ''
        }, [
            h('canvas', {
                ref: canvasRef,
                id: 'spectrum-canvas',
                width: 1280,
                height: 720
            }),
            h('div', { 
                id: 'lyrics-display',
                ref: lyricsRef
            }, 
                transcriptionData && transcriptionData.words ? 
                    transcriptionData.words.map((word, index) => 
                        h('span', {
                            className: `word ${index === currentWordIndex ? 'active' : ''} ${index < currentWordIndex ? 'past' : ''}`,
                            key: index
                        }, word.word)
                    ) : 'Loading...'
            )
        ]),
        h('div', { className: 'controls' }, [
            h('audio', {
                ref: audioRef,
                src: './not-my-fault.mp3',
                controls: true
            }),
            h('button', { 
                onClick: handlePlayPause 
            }, isPlaying ? 'Pause' : 'Play'),
            h('button', { 
                onClick: isRecording ? stopRecording : startRecording,
                disabled: !transcriptionData
            }, isRecording ? 'Stop Recording' : 'Start Recording'),
            h('button', { 
                onClick: autoRecordFullSong,
                disabled: !transcriptionData || isRecording,
                style: { background: '#0f0', color: '#000', fontWeight: 'bold' }
            }, '🎬 Auto Record Full Song'),
            h('span', { id: 'status' }, recordingStatus)
        ])
    ]);
}

// Render the app
render(h(App), document.getElementById('app'));