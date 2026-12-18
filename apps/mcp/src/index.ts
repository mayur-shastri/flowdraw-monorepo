import express from 'express';
import dotenv from 'dotenv';
import diagramRouter from './routes/diagram.route';

dotenv.config();

export const app = express();

app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.get('/', (req, res)=>{
    res.json({message: "Hello World MCP"});
});

app.use('/diagram', diagramRouter);

const PORT = process.env.PORT || 5001;

if (require.main === module) {
    app.listen(PORT, () => {
        console.log(`Listening on port ${PORT}`);
    });
}
