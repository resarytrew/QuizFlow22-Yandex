import { Link } from '@tanstack/react-router';
import QuizPlayer from '../../../components/QuizPlayer';
import { Route } from './playQuiz';

export function PlayQuizPage() {
  const { quizId } = Route.useParams();
  const data = Route.useLoaderData();
  return <QuizPlayer key={quizId} quizId={quizId} data={data} />;
}

export function PlayQuizNotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center">
      <div className="text-center">
        <h1 className="text-2xl font-bold text-gray-900 mb-2">Квиз не найден</h1>
        <p className="text-gray-500">
          Возможно, он был удалён или ещё не опубликован.
        </p>
        <Link to="/" className="text-indigo-600 hover:underline mt-4 inline-block">
          На главную
        </Link>
      </div>
    </div>
  );
}
