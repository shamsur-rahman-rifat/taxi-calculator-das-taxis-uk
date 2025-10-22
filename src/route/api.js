import { Router } from 'express'
import { calculateFare, addressAutocomplete, getRouteInfo} from '../controller/fareController.js'

const router=Router()

router.post('/calculateFare', calculateFare);
router.get('/addressAutocomplete', addressAutocomplete);
router.post('/getRouteInfo', getRouteInfo);

export default router;