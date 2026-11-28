import { Router } from 'express';
import { SupabaseStore } from '../repositories/supabaseStore.js';
import { AuthenticatedRequest, requireAuth, signAuthToken } from '../lib/auth.js';

export const authRouter = Router();

// Admin Sign Up
authRouter.post('/admin/signup', async (req, res, next) => {
  try {
    const { fullName, email, password, state = '', city = '' } = req.body ?? {};
    if (!fullName?.trim() || !email?.trim() || !password || password.length < 8) {
      return res.status(400).json({
        success: false,
        error: 'Full name, email, and a password of at least 8 characters are required.',
      });
    }

    const result = await SupabaseStore.createAdmin({ fullName, email, password, state, city });
    if (!result.ok) {
      return res.status(result.statusCode).json({ success: false, error: result.message });
    }

    const token = signAuthToken({
      sub: result.admin.id,
      email: result.admin.email,
      role: 'ADMIN',
      fullName: result.admin.fullName,
    });

    res.status(201).json({
      success: true,
      token,
      role: 'ADMIN',
      user: result.admin,
      message: 'Admin account created.',
    });
  } catch (err) {
    next(err);
  }
});

// Admin Sign In
authRouter.post('/admin/signin', async (req, res, next) => {
  try {
    const { email, password, state, city } = req.body ?? {};
    if (!email?.trim() || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    const result = await SupabaseStore.signInAdmin({ email, password, state, city });
    if (!result.ok) {
      return res.status(result.statusCode).json({ success: false, error: result.message });
    }

    const token = signAuthToken({
      sub: result.admin.id,
      email: result.admin.email,
      role: 'ADMIN',
      fullName: result.admin.fullName,
    });

    res.json({
      success: true,
      token,
      role: 'ADMIN',
      user: result.admin,
      message: 'Signed in.',
    });
  } catch (err) {
    next(err);
  }
});

// Patient Sign Up
authRouter.post('/patient/signup', async (req, res, next) => {
  try {
    const { fullName, email, phone, password, state = '', city = '', age, gender } = req.body ?? {};
    if (!fullName?.trim() || !email?.trim() || !phone?.trim() || !password || password.length < 4) {
      return res.status(400).json({
        success: false,
        error: 'Full name, email, phone number, and password (min 4 chars) are required.',
      });
    }

    const result = await SupabaseStore.createPatient({
      fullName,
      email,
      phone,
      password,
      state,
      city,
      age,
      gender,
    });
    if (!result.ok) {
      return res.status(result.statusCode).json({ success: false, error: result.message });
    }

    const token = signAuthToken({
      sub: result.patient.id,
      email: result.patient.email,
      role: 'PATIENT',
      fullName: result.patient.fullName,
    });

    res.status(201).json({
      success: true,
      token,
      role: 'PATIENT',
      user: result.patient,
      message: 'Account created. You can now find doctors and reserve a slot.',
    });
  } catch (err) {
    next(err);
  }
});

// Patient Sign In
authRouter.post('/patient/signin', async (req, res, next) => {
  try {
    const { email, password, state, city } = req.body ?? {};
    if (!email?.trim() || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    const result = await SupabaseStore.signInPatient({ email, password, state, city });
    if (!result.ok) {
      return res.status(result.statusCode).json({ success: false, error: result.message });
    }

    const token = signAuthToken({
      sub: result.patient.id,
      email: result.patient.email,
      role: 'PATIENT',
      fullName: result.patient.fullName,
    });

    res.json({
      success: true,
      token,
      role: 'PATIENT',
      user: result.patient,
      message: 'Signed in successfully.',
    });
  } catch (err) {
    next(err);
  }
});

// Doctor Sign Up (Creates pending application for Admin approval)
authRouter.post('/doctor/signup', async (req, res, next) => {
  try {
    const {
      fullName,
      email,
      phone,
      state = '',
      city = '',
      registrationNumber,
      practiceType,
      hospitalName = '',
      clinicName = '',
      specialization,
      department,
      password,
    } = req.body ?? {};

    if (!fullName?.trim() || !email?.trim() || !phone?.trim() || !registrationNumber?.trim() || !practiceType || !password) {
      return res.status(400).json({
        success: false,
        error: 'Full name, email, phone, registration number, practice type, and password are required.',
      });
    }

    if (!['hospital', 'clinic', 'both'].includes(practiceType)) {
      return res.status(400).json({ success: false, error: 'Invalid practice type.' });
    }

    const result = await SupabaseStore.createDoctorApplication({
      fullName,
      email,
      phone,
      state,
      city,
      registrationNumber,
      practiceType,
      hospitalName,
      clinicName,
      specialization,
      department,
      password,
    });

    if (!result.ok) {
      return res.status(result.statusCode).json({ success: false, error: result.message });
    }

    res.status(201).json({
      success: true,
      application: result.application,
      message: result.message,
    });
  } catch (err) {
    next(err);
  }
});

// Doctor Sign In (Requires APPROVED status)
authRouter.post('/doctor/signin', async (req, res, next) => {
  try {
    const { email, password, state, city } = req.body ?? {};
    if (!email?.trim() || !password) {
      return res.status(400).json({ success: false, error: 'Email and password are required.' });
    }

    const result = await SupabaseStore.signInDoctor({ email, password, state, city });
    if (!result.ok) {
      return res.status(result.statusCode).json({ success: false, error: result.message });
    }

    const token = signAuthToken({
      sub: result.doctor.id,
      email: result.doctor.email,
      role: 'DOCTOR',
      fullName: result.doctor.name,
      doctorId: result.doctor.id,
    });

    res.json({
      success: true,
      token,
      role: 'DOCTOR',
      doctorId: result.doctor.id,
      user: result.doctor,
      message: 'Your consultation dashboard is ready.',
    });
  } catch (err) {
    next(err);
  }
});

// Current authenticated user
authRouter.get('/me', requireAuth(), async (req: AuthenticatedRequest, res, next) => {
  try {
    const authUser = req.user!;
    if (authUser.role === 'ADMIN') {
      const admin = await SupabaseStore.getAdminById(authUser.sub);
      if (!admin) return res.status(404).json({ success: false, error: 'Admin account not found.' });
      return res.json({ success: true, role: 'ADMIN', user: admin });
    }
    if (authUser.role === 'DOCTOR') {
      const doctor = await SupabaseStore.getDoctorById(authUser.sub);
      if (!doctor) return res.status(404).json({ success: false, error: 'Doctor account not found.' });
      return res.json({ success: true, role: 'DOCTOR', doctorId: doctor.id, user: doctor });
    }
    const patient = await SupabaseStore.getPatientById(authUser.sub);
    if (!patient) return res.status(404).json({ success: false, error: 'Patient account not found.' });
    return res.json({ success: true, role: 'PATIENT', user: patient });
  } catch (err) {
    next(err);
  }
});
