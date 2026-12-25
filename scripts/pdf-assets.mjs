// Package the Adobe CMaps used by PDF.js for text extraction from some CJK PDFs.
import { cpSync } from 'node:fs'
cpSync('node_modules/pdfjs-dist/cmaps', 'dist/cmaps', { recursive: true })
