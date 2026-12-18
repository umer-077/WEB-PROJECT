import { query } from '../config/mysql.js';

/**
 * Scheduled job: automatically closes active table_sessions that have had no activity
 * for 3 hours, keeping closed sessions and orders in history/CRM.
 */
export function startIdleSessionJob(io, intervalMs = 5 * 60 * 1000) {
  const runSweep = async () => {
    try {
      const result = await query(`
        UPDATE table_sessions
        SET status = 'closed', ended_at = NOW(), attention_type = 'none'
        WHERE status = 'active'
          AND last_activity_at < (NOW() - INTERVAL 3 HOUR)
      `);
      if (result.affectedRows > 0) {
        console.info(`Auto-closed ${result.affectedRows} idle table session(s) (>3 hours inactive).`);
        if (io) io.to('staff').emit('floor:updated', { reason: 'idle_sweep', count: result.affectedRows });
      }
    } catch (error) {
      console.error('Idle session sweep error:', error.message);
    }
  };

  const timer = setInterval(runSweep, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
