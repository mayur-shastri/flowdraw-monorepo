import {Router} from 'express';

const router = Router();

router.post('/generate', (_request, response) => {
    response.status(410).json({ error: 'Legacy diagram generation has been retired.' });
});

export default router;
