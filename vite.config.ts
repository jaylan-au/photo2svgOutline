import { defineConfig } from 'vite';
import { testSvgEndpoint } from './src/testSvgEndpoint';

export default defineConfig({
  plugins: [testSvgEndpoint()],
});
