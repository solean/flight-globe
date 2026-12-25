import { JetBrains_Mono } from 'next/font/google';
import FlightLog from './components/FlightLog';
import Shell from './components/Shell';
import './globals.css';

const mono = JetBrains_Mono({
  weight: ['500', '700'],
  subsets: ['latin'],
  display: 'swap'
});

export const metadata = {
  title: { default: 'Flight globe', template: '%s · Flight globe' },
  description: 'Every flight in the log, on a globe'
};

export const viewport = { themeColor: '#000000', colorScheme: 'dark' };

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={mono.className}>
      <body>
        <FlightLog>
          <Shell>{children}</Shell>
        </FlightLog>
      </body>
    </html>
  );
}
