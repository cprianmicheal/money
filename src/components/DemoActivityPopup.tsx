import { useCallback, useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { DemoActivityRecord } from '../shared/types';
import { apiRequest } from '../lib/api';

const FALLBACK_DEMOS: DemoActivityRecord[] = [
  {
    id: 1,
    clientName: 'David Johnson',
    cashTag: '$DavidJ***',
    avatarUrl: '/src/assets/images/demo_client_david_1796140184345.jpg',
    message: 'David Johnson just withdrew $5,000 from his account.',
    activityDate: new Date().toISOString().slice(0, 10),
    active: true,
    sortOrder: 0,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 2,
    clientName: 'Sarah Williams',
    cashTag: '$SarahW***',
    avatarUrl: '/src/assets/images/demo_client_sarah_1796140185469.jpg',
    message: 'Sarah Williams just withdrew $3,500 from her account.',
    activityDate: new Date().toISOString().slice(0, 10),
    active: true,
    sortOrder: 1,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 3,
    clientName: 'Michael Brown',
    cashTag: '$MichB***',
    avatarUrl: '/src/assets/images/demo_client_michael_1796140186893.jpg',
    message: 'Michael Brown just withdrew $4,200 from his account.',
    activityDate: new Date().toISOString().slice(0, 10),
    active: true,
    sortOrder: 2,
    updatedAt: new Date().toISOString(),
  },
  {
    id: 4,
    clientName: 'James Wilson',
    cashTag: '$JamesW***',
    avatarUrl: '/src/assets/images/demo_client_james_1796140185970.jpg',
    message: 'James Wilson just withdrew $2,800 from his account.',
    activityDate: new Date().toISOString().slice(0, 10),
    active: true,
    sortOrder: 3,
    updatedAt: new Date().toISOString(),
  },
];

function formatIncompleteCashtag(cashTag?: string, clientName?: string): string {
  const raw = (cashTag || '').trim();
  if (raw) {
    const withDollar = raw.startsWith('$') ? raw : `$${raw}`;
    if (withDollar.includes('*') || withDollar.includes('•')) {
      return withDollar;
    }
    const body = withDollar.slice(1);
    const visible = body.slice(0, Math.min(6, Math.max(3, Math.ceil(body.length / 2))));
    return `$${visible}***`;
  }
  const cleanName = (clientName || 'Client').replace(/[^A-Za-z0-9]/g, '');
  const prefix = cleanName.slice(0, Math.min(6, Math.max(3, cleanName.length))) || 'User';
  return `$${prefix}***`;
}

interface DemoActivityPopupProps {
  bottomOffsetClass?: string;
  refreshKey?: number;
}

export function DemoActivityPopup({
  bottomOffsetClass = 'bottom-4',
  refreshKey = 0,
}: DemoActivityPopupProps) {
  const [demoItems, setDemoItems] = useState<DemoActivityRecord[]>(FALLBACK_DEMOS);
  const [demoIndex, setDemoIndex] = useState(0);
  const [demoDismissed, setDemoDismissed] = useState(false);

  const loadDemoActivities = useCallback(async () => {
    try {
      const res = await apiRequest<{ activities: DemoActivityRecord[] }>('/api/public/demo-activities');
      if (res.activities && res.activities.length > 0) {
        setDemoItems(res.activities);
      }
    } catch {
      // Keep fallback demo items
    }
  }, []);

  useEffect(() => {
    void loadDemoActivities();
  }, [loadDemoActivities, refreshKey]);

  useEffect(() => {
    const handleStaticSync = () => {
      void loadDemoActivities();
    };
    window.addEventListener('cash:static-sync', handleStaticSync);
    return () => {
      window.removeEventListener('cash:static-sync', handleStaticSync);
    };
  }, [loadDemoActivities]);

  useEffect(() => {
    if (demoDismissed) return;
    const timer = window.setInterval(() => {
      setDemoIndex((prev) => (prev + 1) % Math.max(1, demoItems.length));
      void loadDemoActivities();
    }, 45_000);
    return () => window.clearInterval(timer);
  }, [demoDismissed, demoItems.length, loadDemoActivities]);

  const activeDemo = demoItems[demoIndex % Math.max(1, demoItems.length)] || FALLBACK_DEMOS[0];

  return (
    <AnimatePresence mode="wait">
      {!demoDismissed && activeDemo && (
        <motion.div
          key={`${activeDemo.id}-${demoIndex}`}
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.28 }}
          className={`fixed ${bottomOffsetClass} right-4 left-4 sm:left-auto sm:w-96 z-20 rounded-2xl bg-white/95 dark:bg-[#0A0A0A]/95 backdrop-blur-md border border-neutral-200 dark:border-[#222222] shadow-2xl p-3.5 flex items-center gap-3.5`}
          role="status"
          aria-live="polite"
        >
          <div className="relative w-11 h-11 rounded-xl overflow-hidden bg-[#00D632]/15 border border-[#00D632]/30 shrink-0">
            <img
              src={activeDemo.avatarUrl}
              alt={activeDemo.clientName}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-[11px] font-mono text-neutral-500 dark:text-[#A1A1A1] truncate">
              Verified withdrawal · {activeDemo.activityDate}
            </p>
            <p className="text-xs font-medium leading-snug text-neutral-900 dark:text-[#F5F5F5] mt-0.5 break-words">
              {activeDemo.message}
            </p>
            <p className="text-[11px] font-mono text-neutral-600 dark:text-[#A1A1A1] mt-1 truncate">
              Cashtag:{' '}
              <span className="font-semibold text-[#009924] dark:text-[#00D632]">
                {formatIncompleteCashtag(activeDemo.cashTag, activeDemo.clientName)}
              </span>{' '}
              · Acct ••••
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDemoDismissed(true)}
            className="p-1.5 rounded-lg text-neutral-400 hover:text-neutral-800 dark:text-[#A1A1A1] dark:hover:text-white transition-colors shrink-0 cursor-pointer"
            aria-label="Dismiss testimonial popup"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
