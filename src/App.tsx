import { useState, useEffect, useCallback } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';

// Array of 5 images that will rotate every 5 minutes for door 4
// Place your images in the /public/img/ directory
const base = import.meta.env.BASE_URL;
const images = [
  `${base}img/image1.png`,
  `${base}img/image2.png`,
  `${base}img/image3.png`,
  `${base}img/image4.png`,
  `${base}img/image5.png`,
  `${base}img/image6.png`,
  `${base}img/image7.png`,
  `${base}img/image8.png`,
  `${base}img/image9.png`,
  `${base}img/image10.png`,
];


// Scrambled order typical for advent calendars
const displayOrder = [
  17, 4, 21, 9, 2, 14, 
  24, 7, 11, 19, 1, 15, 
  8, 22, 5, 13, 20, 3, 
  10, 18, 6, 23, 12, 16
];

// Festive Snowflakes Component
const Snowflakes = () => (
  <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden" aria-hidden="true">
    {[...Array(50)].map((_, i) => (
      <div
        key={i}
        className="snowflake"
        style={{
          width: `${Math.random() * 0.4 + 0.2}rem`,
          height: `${Math.random() * 0.4 + 0.2}rem`,
          left: `${Math.random() * 100}%`,
          animationDuration: `${Math.random() * 5 + 5}s`,
          animationDelay: `${Math.random() * 5}s`,
          opacity: Math.random() * 0.5 + 0.2
        }}
      />
    ))}
  </div>
);

const SantaSleigh = () => (
  <div className="sleigh-animation drop-shadow-2xl flex items-end" aria-hidden="true">
    {/* 
      Tipp: Für einen komplett fotorealistischen Schlitten kannst du die Emojis hier 
      durch ein echtes Bild (z.B. ein transparentes PNG) ersetzen:
      <img src="/assets/realistischer-schlitten.png" alt="Santa" className="w-64 md:w-96" />
    */}
    <div className="flex text-5xl md:text-7xl">
      <span className="reindeer" style={{ animationDelay: '0s' }}>🦌</span>
      <span className="reindeer" style={{ animationDelay: '0.15s' }}>🦌</span>
      <span className="reindeer mr-1 md:mr-2" style={{ animationDelay: '0.3s' }}>🦌</span>
    </div>
    <div className="relative text-5xl md:text-7xl">
      {/* Santa is positioned absolutely to sit "inside" the sleigh */}
      <span
  className="absolute text-4xl md:text-5xl"  style={{bottom: '75%',right: '15%',zIndex: 2,lineHeight: 1}}>🎅</span>
      <span className="relative z-0">🛷</span>
    </div>
  </div>
);

export default function App() {
  const [showStartPage, setShowStartPage] = useState(true);
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [currentContentIndex, setCurrentContentIndex] = useState(images.length - 1);
  const [animatingDoor, setAnimatingDoor] = useState<number | null>(null);

  const handleOpenDoor = useCallback((dayNumber: number) => {
    if (dayNumber === 4) {
      setAnimatingDoor(4);
      setTimeout(() => {
        setCurrentContentIndex((prev) => (prev + 1) % images.length);
        setSelectedDay(dayNumber);
        setAnimatingDoor(null);
      }, 1500);
    } else {
      setSelectedDay(dayNumber);
    }
  }, [images.length]);

  // Auto-restart the loop 10 seconds after the door is opened
  useEffect(() => {
    if (selectedDay === 4) {
      const timer = setTimeout(() => {
        setSelectedDay(null);
        setShowStartPage(true);
      }, 10 * 1000); 
      return () => clearTimeout(timer);
    }
  }, [selectedDay]);

  // Auto-transition from start page to calendar after 10 seconds
  useEffect(() => {
    if (showStartPage) {
      const timer = setTimeout(() => {
        setShowStartPage(false);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [showStartPage]);

  // Auto-open door 4 after 10 seconds on the calendar view
  useEffect(() => {
    if (!showStartPage && selectedDay === null && animatingDoor === null) {
      const timer = setTimeout(() => {
        handleOpenDoor(4);
      }, 5000);
      return () => clearTimeout(timer);
    }
  }, [showStartPage, selectedDay, animatingDoor, handleOpenDoor]);

  const currentImageUrl = images[currentContentIndex];

  if (showStartPage) {
    return (
      <div 
  className="min-h-screen relative flex items-center justify-center overflow-hidden bg-slate-900"
  style={{
    backgroundImage: `url("${import.meta.env.BASE_URL}img/start-bg.png")`,
    backgroundSize: 'cover',
    backgroundPosition: 'center',
  }}
      >
        {/* Dark overlay to make the button stand out more if needed */}
        <div className="absolute inset-0 bg-black/30" />
        
        <Snowflakes />
      </div>
    );
  }

  return (
    <div className="christmas-scene">
      <div className="winter-landscape" aria-hidden="true">
        <div className="winter-moon" />
        <div className="winter-hills" />
        {[0, 1, 2, 3].map(i => <div key={i} className={`winter-tree tree-${i}`}><span>★</span><i/><i/><i/></div>)}
      </div>
      <Snowflakes />
      <SantaSleigh />
      <div className="chalet">
        <header className="chalet-roof">
          <div className="chalet-sign">
            <h1>ABB Technikerschule</h1>
            <h2>Adventskalender</h2>
          </div>
        </header>
        <main className="chalet-wall">
          <div className="chalet-garland" aria-hidden="true">
            <svg viewBox="0 0 600 24" preserveAspectRatio="none">
              <path d="M0 2 Q50 40 100 2 T200 2 T300 2 T400 2 T500 2 T600 2" fill="none" stroke="#174b35" strokeWidth="8" />
              {Array.from({length: 48}, (_, i) => <circle key={i} cx={i*12.5+5} cy={4+18*Math.abs(Math.sin((i*12.5+5)*Math.PI/100))} r="2.5" fill={i%3===0?'#ed7962':'#ffe19a'} />)}
            </svg>
          </div>
          <div className="chalet-grid">
            {displayOrder.map((dayNumber) => {
              const isClickable = dayNumber === 4;
              
              return (
                <motion.div
                  key={dayNumber}
                  layoutId={`door-${dayNumber}`}
                  onClick={() => isClickable && handleOpenDoor(dayNumber)}
                  className={`advent-window ${
                    isClickable
                      ? 'advent-window--active'
                      : 'advent-window--inactive'
                    }`}
                  animate={animatingDoor === dayNumber ? {
                    scale: [1, 1.1, 1.1, 1.1, 1],
                    rotate: [0, -10, 10, -10, 10, -5, 5, 0],
                    boxShadow: ["0px 0px 0px rgba(227,0,15,0)", "0px 0px 30px rgba(227,0,15,0.8)", "0px 0px 0px rgba(227,0,15,0)"]
                  } : {}}
                  transition={{ duration: 1.5, ease: "easeInOut" }}
                  whileHover={isClickable && animatingDoor !== dayNumber ? { scale: 1.05, rotate: Math.random() * 4 - 2 } : {}}
                  whileTap={isClickable && animatingDoor !== dayNumber ? { scale: 0.95 } : {}}
                >
                  <div className="chalet-shutter left" aria-hidden="true" />
                  <div className="chalet-shutter right" aria-hidden="true" />
                  <div className="advent-window__panel">
                    <span className="advent-window__number">{dayNumber}</span>
                  </div>
                  <div className="advent-window__sill" aria-hidden="true" />
                </motion.div>
              );
            })}
          </div>
        </main>
      </div>

      {/* Zoom-in Modal Overlay */}
      <AnimatePresence>
        {selectedDay === 4 && (
          <>
            {/* Backdrop */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedDay(null)}
              className="fixed inset-0 bg-abb-dark/90 backdrop-blur-md z-40"
            />
            
            {/* Modal Content */}
            <div className="fixed inset-0 flex items-center justify-center z-50 p-4 md:p-8 pointer-events-none">
              <motion.div
                layoutId={`door-${selectedDay}`}
                className="bg-white w-auto max-w-[95vw] h-auto max-h-[95vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col pointer-events-auto border-4 border-abb-red"
              >
                {/* Modal Header */}
                <div className="flex items-center justify-between p-4 md:px-6 border-b border-gray-100 bg-white">
                  <div className="flex items-center gap-4">
                    <div className="w-10 h-10 rounded-full bg-abb-red text-white flex items-center justify-center font-bold text-xl shadow-inner">
                      {selectedDay}
                    </div>
                    <h3 className="text-xl font-bold text-abb-dark font-serif">
                      Türchen {selectedDay}: Das Team von ABB TS wünscht allen ein wunderschönes Jahresende!
                    </h3>
                  </div>
                  <button
                    onClick={() => setSelectedDay(null)}
                    className="p-2 text-gray-400 hover:text-abb-red hover:bg-red-50 rounded-full transition-colors"
                    aria-label="Schließen"
                  >
                    <X className="w-6 h-6" />
                  </button>
                </div>
                
                {/* Modal Body (Image) */}
                <div className="flex-1 w-auto h-auto bg-gray-50 relative flex items-center justify-center p-4 overflow-hidden">
                  <img
                    src={currentImageUrl}
                    alt={`Inhalt für Türchen ${selectedDay}`}
                    className="max-w-full max-h-[calc(95vh-120px)] object-contain rounded-lg shadow-sm"
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      // Fallback if image is missing
                      (e.target as HTMLImageElement).src = `https://picsum.photos/seed/abb${currentContentIndex}/800/600`;
                    }}
                  />
                </div>
              </motion.div>
            </div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
