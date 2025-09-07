const fs = require('fs')

const data = JSON.parse(fs.readFileSync('transcription.json', 'utf8'))

const lines = data.words.map(word =>
  `${word.start.toFixed(1)} ${word.end.toFixed(1)}: ${word.word}`
)

fs.writeFileSync('transcription.txt', lines.join('\n'))

console.log(`Converted ${lines.length} words to transcription.txt`)
