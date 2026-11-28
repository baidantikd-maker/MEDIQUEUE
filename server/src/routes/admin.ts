import { Router } from 'express';
import { SupabaseStore } from '../repositories/supabaseStore.js';
import { AuthenticatedRequest, requireAuth } from '../lib/auth.js';

export function createAdminRouter(onDoctorsUpdated: () => void) {
  const router = Router();

  router.use(requireAuth(['ADMIN']));

  // List all doctor applications
  router.get('/applications', async (_req, res, next) => {
    try {
      const applications = await SupabaseStore.listDoctorApplications();
      res.json({ success: true, data: applications });
    } catch (err) {
      next(err);
    }
  });

  // Approve or Reject a doctor application
  router.patch('/applications/:id', async (req: AuthenticatedRequest, res, next) => {
    try {
      const { id } = req.params;
      const { status } = req.body ?? {};
      if (status !== 'APPROVED' && status !== 'REJECTED') {
        return res.status(400).json({ success: false, error: 'Status must be APPROVED or REJECTED.' });
      }

      const result = await SupabaseStore.reviewDoctorApplication(id, status, req.user?.sub);
      if (status === 'APPROVED') {
        onDoctorsUpdated();
      }

      res.json({ success: true, data: result });
    } catch (err) {
      next(err);
    }
  });

  // Admin overview of stored admins, patients, doctors, and applications
  router.get('/overview', async (_req, res, next) => {
    try {
      const overview = await SupabaseStore.getAdminOverview();
      res.json({ success: true, data: overview });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
