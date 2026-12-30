import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./src/**/*.{js,ts,jsx,tsx,mdx}'],
  theme: {
    extend: {
      colors: {
        paper: '#f8f8f6',
        ink: '#141414',
        muted: '#6e6e6a',
        rule: '#dfdfda',
        ochre: '#8a5a2b',
      },
      fontFamily: {
        kai: [
          '"LXGW WenKai TC"',
          '"Kaiti TC"',
          '"STKaiti"',
          '"DFKai-SB"',
          'serif',
        ],
        sans: [
          '"PingFang HK"',
          '"PingFang TC"',
          '"Microsoft JhengHei"',
          '"Noto Sans TC"',
          'sans-serif',
        ],
      },
    },
  },
  plugins: [],
};

export default config;
