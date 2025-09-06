import { h, render, Component } from 'https://esm.sh/preact@10.19.3';
import { useState, useEffect, useRef } from 'https://esm.sh/preact@10.19.3/hooks';

// Load and preprocess transcription data
let transcriptionData = null;

fetch('./transcription.json')
    .then(res => res.json())
    .then(data => {
        const words = data.words || [];
        const processedWords = [];
        
        // Preprocess timing data and detect pauses
        for (let i = 0; i < words.length; i++) {
            const word = { ...words[i] };
            
            // Fix zero-duration words
            if (word.end <= word.start) {
                if (i < words.length - 1) {
                    // Use gap to next word or 0.3 seconds
                    const gap = words[i + 1].start - word.start;
                    word.end = word.start + Math.min(gap * 0.8, 0.3);
                } else {
                    word.end = word.start + 0.3;
                }
            }
            
            // Add interpolation helpers
            word.duration = word.end - word.start;
            word.center = (word.start + word.end) / 2;
            word.type = 'word';
            
            // Check for pause before this word
            if (i > 0) {
                const prevWord = words[i - 1];
                const gapDuration = word.start - prevWord.end;
                
                // Insert spacers for different pause lengths
                if (gapDuration > 2.0) {
                    // Long pause - insert line break
                    processedWords.push({
                        type: 'break',
                        start: prevWord.end,
                        end: word.start,
                        duration: gapDuration
                    });
                } else if (gapDuration > 0.8) {
                    // Medium pause - insert double space
                    processedWords.push({
                        type: 'pause',
                        start: prevWord.end,
                        end: word.start,
                        duration: gapDuration
                    });
                }
            }
            
            processedWords.push(word);
        }
        
        transcriptionData = {
            ...data,
            words: processedWords
        };
    });

function App() {
    const [currentTime, setCurrentTime] = useState(0);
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
    const lyricsAnimationRef = useRef(null);
    const wordElementsRef = useRef([]);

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

    // Smooth animation loop for lyrics
    useEffect(() => {
        if (!audioRef.current || !transcriptionData || !lyricsRef.current) return;
        
        let lastScrollIndex = -1;
        let animationActive = false;
        
        const updateLyrics = (time) => {
            const items = transcriptionData.words || [];
            const wordElements = lyricsRef.current.querySelectorAll('.word');
            
            // Update each word's style smoothly
            wordElements.forEach((element, elementIndex) => {
                // Find the corresponding word item
                let wordIndex = 0;
                let actualWordIndex = 0;
                for (let i = 0; i < items.length; i++) {
                    if (items[i].type === 'word') {
                        if (actualWordIndex === elementIndex) {
                            wordIndex = i;
                            break;
                        }
                        actualWordIndex++;
                    }
                }
                
                const word = items[wordIndex];
                if (!word || word.type !== 'word') return;
                
                // Calculate smooth intensity
                const distance = Math.abs(word.center - time);
                let intensity = Math.exp(-distance * distance / 0.5);
                
                // Boost if we're in the word's time range
                if (time >= word.start - 0.1 && time <= word.end + 0.1) {
                    const progress = Math.max(0, Math.min(1, (time - word.start) / Math.max(0.1, word.duration)));
                    intensity = Math.max(intensity, 0.7 + 0.3 * Math.cos(progress * Math.PI + Math.PI));
                }
                
                // Apply smooth styles directly to DOM for better performance
                const opacity = 0.35 + intensity * 0.65;
                const scale = 1 + intensity * 0.25;
                const glow = intensity * 25;
                
                let r, g, b;
                if (time > word.end + 1.0) {
                    const age = Math.min(3, time - word.end) / 3;
                    r = g = b = Math.floor(200 - age * 100);
                } else if (intensity > 0.4) {
                    const cyanAmount = intensity;
                    r = Math.floor(200 + 55 * (1 - cyanAmount));
                    g = Math.floor(200 + 55 * intensity);
                    b = 255;
                } else {
                    r = g = b = Math.floor(200 + intensity * 55);
                }
                
                element.style.opacity = opacity;
                element.style.transform = `scale(${scale})`;
                element.style.color = `rgb(${r}, ${g}, ${b})`;
                element.style.textShadow = intensity > 0.3 ? 
                    `0 0 ${glow}px rgba(0, 255, 255, ${intensity * 0.7}), 2px 2px 4px rgba(0, 0, 0, 0.8)` :
                    '2px 2px 4px rgba(0, 0, 0, 0.6)';
            });
            
            // Auto-scroll logic
            const currentIndex = items.findIndex(item => 
                item.type === 'word' && time >= item.start && time < item.end
            );
            
            if (currentIndex >= 0 && currentIndex !== lastScrollIndex) {
                lastScrollIndex = currentIndex;
                const allElements = lyricsRef.current.children;
                if (allElements[currentIndex]) {
                    const element = allElements[currentIndex];
                    const container = lyricsRef.current;
                    const elementRect = element.getBoundingClientRect();
                    const containerRect = container.getBoundingClientRect();
                    
                    if (elementRect.bottom > containerRect.bottom - 150 || 
                        elementRect.top < containerRect.top + 150) {
                        element.scrollIntoView({ 
                            behavior: 'smooth', 
                            block: 'center',
                            inline: 'center'
                        });
                    }
                }
            }
        };
        
        const animateLyrics = () => {
            if (!audioRef.current || !animationActive) return;
            updateLyrics(audioRef.current.currentTime);
            lyricsAnimationRef.current = requestAnimationFrame(animateLyrics);
        };
        
        // Handle seek events
        const handleSeeked = () => {
            if (audioRef.current) {
                lastScrollIndex = -1; // Reset scroll index to force re-scroll
                updateLyrics(audioRef.current.currentTime);
            }
        };
        
        // Handle time updates when not playing (for seeking while paused)
        const handleTimeUpdate = () => {
            if (!isPlaying && audioRef.current) {
                updateLyrics(audioRef.current.currentTime);
            }
        };
        
        // Add event listeners
        const audio = audioRef.current;
        audio.addEventListener('seeked', handleSeeked);
        audio.addEventListener('timeupdate', handleTimeUpdate);
        
        // Start or stop animation based on playing state
        if (isPlaying) {
            animationActive = true;
            animateLyrics();
        } else {
            animationActive = false;
            if (lyricsAnimationRef.current) {
                cancelAnimationFrame(lyricsAnimationRef.current);
            }
        }
        
        return () => {
            animationActive = false;
            if (lyricsAnimationRef.current) {
                cancelAnimationFrame(lyricsAnimationRef.current);
            }
            audio.removeEventListener('seeked', handleSeeked);
            audio.removeEventListener('timeupdate', handleTimeUpdate);
        };
    }, [isPlaying, transcriptionData]);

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
            // Reset audio to start and reset time tracking
            audioRef.current.currentTime = 0;
            setCurrentTime(0);
            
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
                    transcriptionData.words.map((item, index) => {
                        if (item.type === 'break') {
                            // Line break for long pauses
                            return h('div', { 
                                key: `break-${index}`,
                                style: { 
                                    width: '100%', 
                                    height: '30px',
                                    display: 'block'
                                }
                            });
                        } else if (item.type === 'pause') {
                            // Visual spacer for medium pauses
                            return h('span', {
                                key: `pause-${index}`,
                                style: {
                                    display: 'inline-block',
                                    width: '40px',
                                    opacity: 0.3
                                }
                            }, '•');
                        } else {
                            // Regular word
                            return h('span', {
                                className: 'word',
                                key: index
                            }, item.word);
                        }
                    }) : 'Loading...'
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