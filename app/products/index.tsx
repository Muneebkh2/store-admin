import { Route, Routes } from 'react-router-dom';
import { ProductList } from './ProductList';
import { EditProductPage, NewProductPage } from './ProductPage';
import './products.css';

export default function Products() {
	return (
		<Routes>
			<Route index element={ <ProductList /> } />
			<Route path="new" element={ <NewProductPage /> } />
			<Route path=":id" element={ <EditProductPage /> } />
		</Routes>
	);
}
