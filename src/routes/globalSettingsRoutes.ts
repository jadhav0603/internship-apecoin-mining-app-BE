import express from 'express';
import { getGlobalSettings } from '../controllers/globalSettingsController.js';

const router = express.Router();

router.get('/', getGlobalSettings);

export default router;
