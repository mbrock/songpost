const fs = require('fs')

const data = JSON.parse(fs.readFileSync('transcription.json', 'utf8'))
const words = data.words

let matchCount = 0
let mismatchCount = 0
let mismatches = []

for (let i = 0; i < words.length - 1; i++) {
  const currentEnd = words[i].end
  const nextStart = words[i + 1].start

  if (Math.abs(currentEnd - nextStart) < 0.001) {
    matchCount++
  } else {
    mismatchCount++
    const gap = nextStart - currentEnd
    mismatches.push({
      index: i,
      word: words[i].word,
      nextWord: words[i + 1].word,
      end: currentEnd.toFixed(3),
      nextStart: nextStart.toFixed(3),
      gap: gap.toFixed(3)
    })
  }
}

console.log(`Total words: ${words.length}`)
console.log(`Matches (end = next start): ${matchCount}`)
console.log(`Mismatches: ${mismatchCount}`)
console.log(`\nFirst 10 mismatches:`)
mismatches.slice(0, 10).forEach(m => {
  console.log(`  "${m.word}" → "${m.nextWord}": end=${m.end}, nextStart=${m.nextStart}, gap=${m.gap}s`)
})

// Check for zero-duration words
const zeroDuration = words.filter(w => w.end === w.start)
console.log(`\nWords with zero duration (end = start): ${zeroDuration.length}`)
if (zeroDuration.length > 0) {
  console.log('First 5 zero-duration words:')
  zeroDuration.slice(0, 5).forEach(w => {
    console.log(`  "${w.word}" at ${w.start.toFixed(3)}`)
  })
}
