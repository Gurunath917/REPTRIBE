import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { BottomNav } from './components/BottomNav';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiveProfileView } from './components/LiveProfileView';
import { NotificationDrawer } from './components/NotificationDrawer';
import { LivePassThePulseModal, PassThePulseModal } from './components/PassThePulseModal';
import { AuthProvider, useAuth } from './hooks/useAuth';
import { LiveFitnessProvider, useLiveFitness } from './hooks/useLiveFitness';
import { LiveSquadProvider } from './hooks/useLiveSquad';
import { RepTribeProvider, useRepTribe } from './hooks/useRepTribe';
import { HomeScreen } from './screens/HomeScreen';
import { JoinSquadScreen } from './screens/JoinSquadScreen';
import { LiveHomeScreen } from './screens/LiveHomeScreen';
import { LiveProgressScreen } from './screens/LiveProgressScreen';
import { LiveSquadScreen } from './screens/LiveSquadScreen';
import { MissionPlayerScreen } from './screens/MissionPlayerScreen';
import { MissionSetupScreen } from './screens/MissionSetupScreen';
import { ProgressScreen } from './screens/ProgressScreen';
import { SquadScreen } from './screens/SquadScreen';

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function ToastBanner() {
  const { isLiveMode } = useAuth();
  const { toast } = useRepTribe();
  const { liveToast } = useLiveFitness();
  const activeToast = isLiveMode ? liveToast : toast;

  return (
    <AnimatePresence>
      {activeToast && (
        <motion.div
          key={activeToast.id}
          initial={{ opacity: 0, y: -14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          transition={{ duration: 0.2 }}
          role="status"
          aria-live="polite"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[70] w-[calc(100%-32px)] max-w-[390px] pointer-events-none"
        >
          <div
            className={`rounded-[14px] px-4 py-3 text-[13px] font-semibold text-center shadow-2xl border ${
              activeToast.tone === 'lime'
                ? 'bg-[#B7FF00] text-[#101800] border-[#B7FF00]'
                : 'bg-[#141D15] text-[#F4F7F2] border-white/[0.14]'
            }`}
          >
            {activeToast.message}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function AppShell() {
  const location = useLocation();
  const { isLiveMode } = useAuth();
  const { pulseModalOpen, setPulseModalOpen, notificationsOpen, setNotificationsOpen } = useRepTribe();
  const { pulseModalOpen: livePulseOpen, setPulseModalOpen: setLivePulseOpen } = useLiveFitness();

  const showBottomNav = ['/', '/squad', '/progress'].includes(location.pathname);

  return (
    <div className="min-h-screen w-full rep-desktop-backdrop flex justify-center">
      <div className="relative w-full max-w-[430px] min-h-screen bg-[#050706] overflow-x-hidden sm:border-x sm:border-white/[0.06] sm:shadow-[0_0_90px_rgba(0,0,0,0.85)]">
        {/* Subtle top ambient glow matching PDF theme */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed sm:absolute top-0 left-0 right-0 h-[340px] rep-ambient-top z-0"
        />

        <div className="relative z-10 min-h-screen">
          <ScrollToTop />
          <AnimatePresence mode="wait">
            <motion.div
              key={`${isLiveMode ? 'live' : 'demo'}-${location.pathname}`}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
            >
              <Routes location={location}>
                <Route path="/" element={isLiveMode ? <LiveHomeScreen /> : <HomeScreen />} />
                <Route path="/profile" element={isLiveMode ? <LiveProfileView /> : <Navigate to="/" replace />} />
                <Route path="/setup" element={<MissionSetupScreen />} />
                <Route path="/player" element={<MissionPlayerScreen />} />
                <Route
                  path="/squad"
                  element={isLiveMode ? <LiveSquadScreen /> : <SquadScreen />}
                />
                <Route path="/join/:inviteCode" element={<JoinSquadScreen />} />
                <Route
                  path="/progress"
                  element={isLiveMode ? <LiveProgressScreen /> : <ProgressScreen />}
                />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </motion.div>
          </AnimatePresence>
        </div>

        {showBottomNav && <BottomNav />}

        {isLiveMode ? (
          <LivePassThePulseModal
            open={livePulseOpen}
            onClose={() => setLivePulseOpen(false)}
          />
        ) : (
          <>
            <PassThePulseModal
              open={pulseModalOpen}
              onClose={() => setPulseModalOpen(false)}
            />
            <NotificationDrawer
              open={notificationsOpen}
              onClose={() => setNotificationsOpen(false)}
            />
          </>
        )}
        <ToastBanner />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <AuthProvider>
          <LiveSquadProvider>
            <LiveFitnessProvider>
              <RepTribeProvider>
                <BrowserRouter>
                  <AppShell />
                </BrowserRouter>
              </RepTribeProvider>
            </LiveFitnessProvider>
          </LiveSquadProvider>
        </AuthProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
}
