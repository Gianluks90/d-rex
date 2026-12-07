import path from 'path'
import { defineConfig } from 'vite'
import copy from 'rollup-plugin-copy'
import del from 'rollup-plugin-delete'
import minifyEs from './rollup-plugin-minifyEs'

export default defineConfig({
	base: process.env.NODE_ENV === 'production' ? './' : './src',
  build: {
    lib: {
      entry: path.resolve(__dirname, 'src/index.js'),
      name: 'd-rex',
			// format: ['es','esm'],
			fileName: (format) => ({
        es: `d-rex.es.js`,
        esm: `d-rex.es.min.js`,
      })[format]
    },
    rollupOptions: {
			preserveEntrySignatures: 'allow-extension',
      input: {
				main: path.resolve(__dirname, 'src/index.js')
			},
			output: [
				{
					format: "es",
					chunkFileNames: (chunkInfo) => `${chunkInfo.name}.js`,
					sourcemap: true,
				},
				{
					format: "esm",
					chunkFileNames: (chunkInfo) => `${chunkInfo.name}.min.js`,
					sourcemap: false,
					plugins: [
						minifyEs(),
					]
				}
			],
			plugins: [
				copy({
					targets: [
						{
							// src: path.resolve(__dirname, 'src/assets/*'),
							src: [
								path.resolve(__dirname, 'dist/assets/d-rex/*')
							],
							dest: path.resolve(__dirname, 'dist/assets')
						}
					],
					hook: 'writeBundle'
				}),
				del({ 
					targets: path.resolve(__dirname, 'dist/assets/d-rex'),
					hook: 'closeBundle'
				})
				// visualizer({
				// 	open: true,
				// 	brotliSize: true
				// })
			]
    },
  }
})